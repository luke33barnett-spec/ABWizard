/**
 * Browser-only DuckDB-WASM singleton, running in its own Web Worker from the
 * bundles scripts/copy-duckdb-assets.mjs places in /public/duckdb.
 *
 * The worker runs one query at a time, so requests go through a small priority
 * queue: screens first, background scans last, and anything cancelled before
 * its turn is never sent.
 */
import "client-only";
import type { AsyncDuckDB, AsyncDuckDBConnection } from "@duckdb/duckdb-wasm";
import type { DbAdapter, FileReport, Row } from "@/lib/ingest";
import { ensureRawTable, rebuildDerived } from "@/lib/ingest";
import type { IdentityState } from "@/lib/identity";
import { COPY_RAW_OPTS, restoreRawSql } from "@/lib/sql/schema";
import { gunzip, gzip, idbDelete, idbGet, idbPut } from "@/lib/persistence";

export interface QueryOptions {
  signal?: AbortSignal;
  /** Background work yields to screens. */
  background?: boolean;
}
export interface RestoreResult {
  restored: boolean;
  reports: FileReport[];
  savedAt: string | null;
  /** Read from the v1 app's snapshot. */
  migrated: boolean;
}
export interface BrowserDb extends DbAdapter {
  run<T extends object = Row>(sql: string, params?: (string | number)[], opts?: QueryOptions): Promise<T[]>;
  exportCsv(): Promise<Uint8Array>;
  saveSnapshot(reports: FileReport[]): Promise<void>;
  restoreSnapshot(identity: IdentityState): Promise<RestoreResult>;
  /** Replaces the working tables with a backup's data. Persisting is a separate, explicit step. */
  loadCsv(csv: Uint8Array, identity: IdentityState): Promise<void>;
  reset(): Promise<void>;
}

let instance: Promise<BrowserDb> | null = null;

export function getDuckDb(): Promise<BrowserDb> {
  if (typeof window === "undefined") return Promise.reject(new Error("DuckDB-WASM is browser-only"));
  instance ??= create().catch((err) => {
    instance = null;
    throw err;
  });
  return instance;
}

async function create(): Promise<BrowserDb> {
  const duckdb = await import("@duckdb/duckdb-wasm");
  const base = new URL("/duckdb/", window.location.origin).toString();
  const bundle = await duckdb.selectBundle({
    mvp: { mainModule: `${base}duckdb-mvp.wasm`, mainWorker: `${base}duckdb-browser-mvp.worker.js` },
    eh: { mainModule: `${base}duckdb-eh.wasm`, mainWorker: `${base}duckdb-browser-eh.worker.js` },
  });
  const worker = new Worker(bundle.mainWorker!);
  const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
  await db.open({ query: { castBigIntToDouble: true, castDecimalToDouble: true } });
  const conn = await db.connect();
  // JSON/Parquet are runtime-downloaded extensions. Never fetch them: no third-party requests, works offline.
  await conn.query("SET autoinstall_known_extensions = false");
  await conn.query("SET autoload_known_extensions = false");
  return wrap(db, conn);
}

/** Arrow → plain JS rows: dates to YYYY-MM-DD, bigint to number, Arrow vectors to arrays. */
function toRows(table: { schema: { fields: { name: string; type: unknown }[] }; toArray(): { toJSON(): Row }[] }): Row[] {
  const dateCols = new Set(table.schema.fields.filter((f) => /^Date/i.test(String(f.type))).map((f) => f.name));
  return table.toArray().map((r) => {
    const o = r.toJSON();
    for (const k of Object.keys(o)) {
      const v = o[k] as unknown;
      if (typeof v === "bigint") o[k] = Number(v);
      else if (v instanceof Date) o[k] = v.toISOString().slice(0, 10);
      else if (dateCols.has(k) && typeof v === "number") o[k] = new Date(v).toISOString().slice(0, 10);
      else if (v && typeof v === "object" && typeof (v as { toArray?: unknown }).toArray === "function") o[k] = Array.from((v as { toArray(): ArrayLike<unknown> }).toArray());
    }
    return o;
  });
}

const SNAPSHOT_KEY = "dataset-snapshot-v3";
const V1_SNAPSHOT_KEY = "dataset-snapshot-v2";

interface Snapshot {
  csv: Uint8Array;
  gz: boolean;
  reports: FileReport[];
  savedAt: string;
}

interface Job {
  go: () => Promise<void>;
  background: boolean;
}

export function abortError(): Error {
  return new DOMException("Cancelled", "AbortError");
}

function wrap(db: AsyncDuckDB, conn: AsyncDuckDBConnection): BrowserDb {
  const queue: Job[] = [];
  let busy = false;
  const pump = async () => {
    if (busy) return;
    busy = true;
    try {
      while (queue.length) {
        const i = queue.findIndex((j) => !j.background);
        const [job] = queue.splice(Math.max(0, i), 1);
        await job.go();
      }
    } finally {
      busy = false;
    }
  };
  const enqueue = <T>(fn: () => Promise<T>, opts: QueryOptions = {}): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      queue.push({
        background: opts.background ?? false,
        go: async () => {
          if (opts.signal?.aborted) return reject(abortError());
          try {
            resolve(await fn());
          } catch (e) {
            reject(e);
          }
        },
      });
      void pump();
    });

  const run = <T extends object = Row>(sql: string, params: (string | number)[] = [], opts?: QueryOptions) =>
    enqueue(async () => {
      if (!params.length) return toRows((await conn.query(sql)) as unknown as Parameters<typeof toRows>[0]) as T[];
      const stmt = await conn.prepare(sql);
      try {
        return toRows((await stmt.query(...params)) as unknown as Parameters<typeof toRows>[0]) as T[];
      } finally {
        await stmt.close();
      }
    }, opts);

  const loadCsv = async (csv: Uint8Array, identity: IdentityState) => {
    const nl = csv.indexOf(10);
    if (nl < 0) throw new Error("The saved dataset is empty.");
    const header = new TextDecoder().decode(csv.subarray(0, nl));
    const name = "abw_restore.csv";
    const sql = restoreRawSql(name, header); // validates before anything is dropped
    await db.registerFileBuffer(name, csv.slice());
    try {
      await adapter.exec("DROP TABLE IF EXISTS pitches_raw");
      await ensureRawTable(adapter);
      await adapter.exec(sql);
    } finally {
      await db.dropFile(name);
    }
    await rebuildDerived(adapter, identity);
  };

  const adapter: BrowserDb = {
    run,
    query: <T extends object = Row>(sql: string, params?: (string | number)[]) => run<T>(sql, params),
    async exec(sql: string) {
      await enqueue(() => conn.query(sql));
    },
    async registerText(name: string, text: string) {
      await db.registerFileText(name, text);
      return name;
    },
    async dropFile(name: string) {
      await db.dropFile(name);
    },
    async exportCsv() {
      const name = "abw_snapshot.csv";
      await db.registerEmptyFileBuffer(name);
      await adapter.exec(`COPY pitches_raw TO '${name}' ${COPY_RAW_OPTS}`);
      const buf = await db.copyFileToBuffer(name);
      await db.dropFile(name);
      return buf;
    },
    async saveSnapshot(reports: FileReport[]) {
      const { data, gz } = await gzip(await adapter.exportCsv());
      const snap: Snapshot = { csv: data, gz, reports, savedAt: new Date().toISOString() };
      await idbPut(SNAPSHOT_KEY, snap);
    },
    async restoreSnapshot(identity: IdentityState) {
      const v3 = await idbGet<Snapshot>(SNAPSHOT_KEY);
      const snap = v3?.csv?.byteLength ? v3 : await idbGet<Snapshot>(V1_SNAPSHOT_KEY);
      if (!snap?.csv?.byteLength) return { restored: false, reports: [], savedAt: null, migrated: false };
      const csv = snap.gz
        ? await gunzip(new Uint8Array(snap.csv)).catch(() => {
            throw new Error("The saved copy in this browser is damaged or incomplete.");
          })
        : new Uint8Array(snap.csv);
      await loadCsv(csv, identity);
      return { restored: true, reports: snap.reports ?? [], savedAt: snap.savedAt ?? null, migrated: !v3?.csv?.byteLength };
    },
    loadCsv,
    async reset() {
      for (const t of ["enriched_pitches", "player_map", "pitches_raw"]) await adapter.exec(`DROP TABLE IF EXISTS ${t}`);
      await idbDelete(SNAPSHOT_KEY);
      await idbDelete(V1_SNAPSHOT_KEY);
    },
  };
  return adapter;
}
