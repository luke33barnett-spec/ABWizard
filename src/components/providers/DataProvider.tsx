"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { BrowserDb } from "@/lib/duckdb";
import type { AskEnv, Entity } from "@/lib/ask/types";
import { OUR_TEAM_CODE } from "@/lib/baseball";
import { buildBackup, readBackup, type BackupContents } from "@/lib/backup";
import type { IdentityState, PlayerSource } from "@/lib/identity";
import { loadPlayerSources } from "@/lib/identity";
import { getDatasetSummary, ingestCsvFiles, rebuildDerived, type DatasetSummary, type FileReport, type IngestResult, type Row } from "@/lib/ingest";
import { DEFAULT_FILTERS, globalToFilter, parseSavedFilters, periodLabel, seasonsFrom, type FilterContext, type GlobalFilters } from "@/lib/periods";
import { describeStorageError, idbGet, idbPut } from "@/lib/persistence";
import { whereSql, type PitchFilter } from "@/lib/stats/filters";
import { EMPTY_USER_DATA, parseUserData, USER_DATA_KEY, type UserData } from "@/lib/userdata";

export type DataStatus = "booting" | "empty" | "loading" | "ready" | "error" | "restore-failed";
type Params = (string | number)[];
interface CacheEntry {
  promise: Promise<Row[]>;
  refs: number;
  done: boolean;
  ctrl: AbortController;
}
export interface Hitter extends Entity {
  team: string;
  side: string | null;
  pitches: number;
  first: string | null;
  last: string | null;
}

interface DataContextValue {
  status: DataStatus;
  error: string | null;
  progress: string | null;
  notice: string | null;
  setNotice: (n: string | null) => void;
  db: BrowserDb | null;
  summary: DatasetSummary | null;
  reports: FileReport[];
  savedAt: string | null;
  lastIngest: IngestResult | null;
  /** Changes whenever the pitches or player identities change. */
  version: string;
  filters: GlobalFilters;
  setFilters: (patch: Partial<GlobalFilters>) => void;
  /** Filters without pitch or date limits that no longer exist in the data. */
  ctx: FilterContext;
  filter: PitchFilter;
  where: string;
  teamLabel: string;
  periodText: string;
  /** Every hitter in the dataset, before filters, most plate appearances first. */
  hitters: Hitter[];
  sources: PlayerSource[];
  user: UserData;
  updateUser: (fn: (u: UserData) => UserData) => void;
  setIdentity: (next: IdentityState) => Promise<void>;
  askEnv: (selected: string | null) => AskEnv;
  acquire: (sql: string, params: Params) => { promise: Promise<Row[]>; release: () => void };
  run: (sql: string, params?: Params) => Promise<Row[]>;
  loadFiles: (files: File[]) => Promise<void>;
  loadDemo: () => Promise<void>;
  clearData: () => Promise<void>;
  exportBackup: () => Promise<Blob>;
  readBackupFile: (f: File) => Promise<BackupContents>;
  restoreBackup: (b: BackupContents) => Promise<void>;
  retryBoot: () => void;
}
const Ctx = createContext<DataContextValue | null>(null);
const FILTER_KEY = "abwizard.filters.v1";
const CACHE_MAX = 240;

function savedFilters(): GlobalFilters {
  try {
    return parseSavedFilters(JSON.parse(localStorage.getItem(FILTER_KEY) ?? "null"));
  } catch {
    return DEFAULT_FILTERS;
  }
}
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function DataProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<BrowserDb | null>(null);
  const [status, setStatus] = useState<DataStatus>("booting");
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>("Starting the local database");
  const [notice, setNotice] = useState<string | null>(null);
  const [summary, setSummary] = useState<DatasetSummary | null>(null);
  const [reports, setReports] = useState<FileReport[]>([]);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [lastIngest, setLastIngest] = useState<IngestResult | null>(null);
  const [version, setVersion] = useState("0");
  const [filters, setFiltersState] = useState<GlobalFilters>(DEFAULT_FILTERS);
  const [hitters, setHitters] = useState<Hitter[]>([]);
  const [sources, setSources] = useState<PlayerSource[]>([]);
  const [user, setUser] = useState<UserData>(EMPTY_USER_DATA);
  const [attempt, setAttempt] = useState(0);
  const cache = useRef(new Map<string, CacheEntry>());
  const channel = useRef<BroadcastChannel | null>(null);
  const userRef = useRef(user);

  /** Re-reads everything derived from the tables. Call after any change to pitches or identities. */
  const refresh = useCallback(async (inst: BrowserDb, src?: PlayerSource[]) => {
    cache.current.clear();
    const s = await getDatasetSummary(inst, OUR_TEAM_CODE);
    if (s?.pitches) {
      const rows = await inst.run(`SELECT batter_name, mode(batter_team) AS team, bool_or(batter_team = ?) AS ours, count(*) AS pitches,
        count(*) FILTER (WHERE is_pa_terminal_pitch AND pa_is_complete) AS pas, mode(batter_side) AS side, CAST(min(game_date) AS VARCHAR) AS first, CAST(max(game_date) AS VARCHAR) AS last,
        list(DISTINCT batter_source_name) AS aliases FROM enriched_pitches GROUP BY 1 ORDER BY pas DESC, 1`, [OUR_TEAM_CODE]);
      setHitters(rows.map((r) => ({ name: String(r.batter_name), aliases: (r.aliases as string[]).filter((a) => a && a !== r.batter_name), ours: Boolean(r.ours), team: String(r.team ?? ""), side: (r.side as string) ?? null, pitches: Number(r.pitches), pas: Number(r.pas), first: (r.first as string) ?? null, last: (r.last as string) ?? null })));
      setSources(src ?? (await loadPlayerSources(inst)));
    } else {
      setHitters([]);
      setSources([]);
    }
    setSummary(s?.pitches ? s : null);
    setStatus(s?.pitches ? "ready" : "empty");
    setVersion(`${s?.pitches ?? 0}.${s?.games ?? 0}.${s?.hitters ?? 0}.${s?.maxDate ?? ""}.${JSON.stringify(userRef.current.identity.merges.filter((m) => !m.reversedAt).map((m) => m.id))}`);
  }, []);

  useEffect(() => {
    let off = false;
    (async () => {
      let inst: BrowserDb;
      try {
        const { getDuckDb } = await import("@/lib/duckdb");
        inst = await getDuckDb();
      } catch (e) {
        if (!off) {
          setError(msg(e));
          setStatus("error");
          setProgress(null);
        }
        return;
      }
      try {
        const u = parseUserData(await idbGet(USER_DATA_KEY));
        if (off) return;
        userRef.current = u;
        setUser(u);
        setFiltersState(savedFilters());
        setDb(inst);
        setProgress("Opening your saved data");
        const r = await inst.restoreSnapshot(u.identity);
        if (off) return;
        setReports(r.reports);
        setSavedAt(r.savedAt);
        await refresh(inst);
        if (r.migrated) {
          // The old copy stays where it is; this writes a second one in the new layout.
          await inst.saveSnapshot(r.reports);
          if (!off) setNotice("Your saved data was carried over from the previous version. Nothing needs to be imported again.");
        }
      } catch (e) {
        // Never continue as "empty": a later import would then replace data we simply failed to read.
        if (!off) {
          setError(describeStorageError(e));
          setStatus("restore-failed");
        }
      } finally {
        if (!off) setProgress(null);
      }
    })();
    return () => {
      off = true;
    };
  }, [refresh, attempt]);

  // Keep a second open tab in step, so it never saves over newer notes or merges.
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const c = new BroadcastChannel("abwizard");
    channel.current = c;
    c.onmessage = (e: MessageEvent<{ user?: unknown; data?: boolean }>) => {
      if (e.data.user) {
        const u = parseUserData(e.data.user);
        const merged = JSON.stringify(u.identity) !== JSON.stringify(userRef.current.identity);
        userRef.current = u;
        setUser(u);
        if (merged) setNotice("Player identities changed in another tab. Reload this tab to use them.");
      }
      if (e.data.data) setNotice("The dataset changed in another tab. Reload this tab to use it.");
    };
    return () => c.close();
  }, []);

  const updateUser = useCallback((fn: (u: UserData) => UserData) => {
    const next = fn(userRef.current);
    if (next === userRef.current) return;
    userRef.current = next;
    setUser(next);
    idbPut(USER_DATA_KEY, next).then(
      () => channel.current?.postMessage({ user: next }),
      (e) => setNotice(describeStorageError(e)),
    );
  }, []);

  const setFilters = useCallback((patch: Partial<GlobalFilters>) => {
    setFiltersState((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(FILTER_KEY, JSON.stringify(next));
      } catch {
        /* private window: filters simply are not remembered */
      }
      return next;
    });
  }, []);

  const ctx = useMemo<FilterContext>(() => ({ seasons: seasonsFrom(summary?.gameList ?? []), customPeriods: user.periods, gameTags: user.gameTags, gameIds: (summary?.gameList ?? []).map((g) => g.game_id) }), [summary, user.periods, user.gameTags]);
  const filter = useMemo(() => globalToFilter(filters, ctx), [filters, ctx]);
  const where = useMemo(() => whereSql(filter), [filter]);
  const teamLabel = filters.team === "ALL" ? "All hitters" : filters.team === OUR_TEAM_CODE ? "Alabama" : filters.team;
  const periodText = periodLabel(filters.period, ctx.seasons, ctx.customPeriods);

  /** Shared, reference-counted results: two charts asking the same thing cost one query, and leaving a page cancels what it no longer needs. */
  const acquire = useCallback(
    (sql: string, params: Params) => {
      const key = params.length ? `${sql}\u0000${JSON.stringify(params)}` : sql;
      const m = cache.current;
      let e = m.get(key);
      if (!e) {
        const ctrl = new AbortController();
        const promise = db ? db.run(sql, params, { signal: ctrl.signal }) : Promise.reject<Row[]>(new Error("The local database is still starting."));
        const entry: CacheEntry = { promise, refs: 0, done: false, ctrl };
        promise.then(
          () => (entry.done = true),
          () => m.get(key) === entry && m.delete(key),
        );
        e = entry;
        m.set(key, e);
        if (m.size > CACHE_MAX) for (const [k, v] of m) if (v.done && v.refs === 0) { m.delete(k); if (m.size <= CACHE_MAX) break; }
      } else {
        m.delete(key); // most recently used goes last
        m.set(key, e);
      }
      const entry = e;
      entry.refs++;
      return {
        promise: entry.promise,
        release: () => {
          entry.refs--;
          if (entry.refs === 0 && !entry.done) {
            if (m.get(key) === entry) m.delete(key);
            entry.ctrl.abort();
          }
        },
      };
    },
    [db],
  );
  const run = useCallback((sql: string, params: Params = []) => {
    const a = acquire(sql, params);
    return a.promise.finally(a.release);
  }, [acquire]);

  const save = useCallback(async (inst: BrowserDb, all: FileReport[]) => {
    setProgress("Saving to this browser");
    try {
      await inst.saveSnapshot(all);
      setSavedAt(new Date().toISOString());
      channel.current?.postMessage({ data: true });
      await navigator.storage?.persist?.().catch(() => false);
      const est = await navigator.storage?.estimate?.();
      if (est?.quota && est.usage && est.usage / est.quota > 0.8) setNotice(`This browser is using ${Math.round((est.usage / est.quota) * 100)}% of its storage for this site. Export a backup before importing more.`);
    } catch (e) {
      setNotice(`${describeStorageError(e)} The data is loaded for this session only.`);
    }
  }, []);

  const ingest = useCallback(
    async (files: { name: string; text: string }[]) => {
      if (!db || status === "restore-failed") return;
      setStatus("loading");
      try {
        const result = await ingestCsvFiles(db, files, setProgress, userRef.current.identity);
        const all = [...reports.filter((r) => !files.some((f) => f.name === r.fileName)), ...result.files];
        if (result.insertedRows) await save(db, all);
        setReports(all);
        setLastIngest(result);
      } catch (e) {
        setNotice(`The import stopped: ${msg(e)} Your earlier data was not changed on disk.`);
      } finally {
        await refresh(db).catch((e) => {
          setError(msg(e));
          setStatus("error");
        });
        setProgress(null);
      }
    },
    [db, reports, refresh, save, status],
  );
  const loadFiles = useCallback(
    async (files: File[]) => {
      const csvs = files.filter((f) => /\.(csv|txt)$/i.test(f.name));
      if (csvs.length < files.length) setNotice(`${files.length - csvs.length} file${files.length - csvs.length > 1 ? "s were" : " was"} skipped: only .csv and .txt can be imported.`);
      if (!csvs.length) return;
      setProgress(`Reading ${csvs.length} file${csvs.length > 1 ? "s" : ""}`);
      await ingest(await Promise.all(csvs.map(async (f) => ({ name: f.name, text: await f.text() }))));
    },
    [ingest],
  );
  const loadDemo = useCallback(async () => {
    setProgress("Building a fictional demo season");
    const { generateDemoFiles } = await import("@/lib/mock-data");
    await ingest(generateDemoFiles());
  }, [ingest]);

  const setIdentity = useCallback(
    async (next: IdentityState) => {
      if (!db) return;
      setProgress("Recalculating every statistic");
      try {
        const src = await rebuildDerived(db, next);
        updateUser((u) => ({ ...u, identity: next }));
        await refresh(db, src);
      } catch (e) {
        await rebuildDerived(db, userRef.current.identity).catch(() => undefined);
        setNotice(`The change was not applied: ${msg(e)}`);
      } finally {
        setProgress(null);
      }
    },
    [db, refresh, updateUser],
  );

  const clearData = useCallback(async () => {
    if (!db) return;
    await db.reset();
    setReports([]);
    setSavedAt(null);
    setLastIngest(null);
    await refresh(db);
    setError(null);
  }, [db, refresh]);

  const exportBackup = useCallback(async () => {
    if (!db) throw new Error("The local database is not ready.");
    return buildBackup({ createdAt: new Date().toISOString(), pitches: summary?.pitches ?? 0, reports, userData: userRef.current, csv: await db.exportCsv() });
  }, [db, reports, summary]);
  const readBackupFile = useCallback(async (f: File) => readBackup(new Uint8Array(await f.arrayBuffer())), []);
  const restoreBackup = useCallback(
    async (b: BackupContents) => {
      if (!db) return;
      setStatus("loading");
      setProgress("Restoring the backup");
      const previous = summary ? await db.exportCsv() : null;
      try {
        await db.loadCsv(b.csv, b.userData.identity);
        updateUser(() => b.userData);
        setReports(b.reports);
        await save(db, b.reports);
      } catch (e) {
        if (previous) await db.loadCsv(previous, userRef.current.identity);
        setNotice(`The backup was not restored: ${msg(e)} Your current data is unchanged.`);
      } finally {
        await refresh(db);
        setProgress(null);
      }
    },
    [db, refresh, save, summary, updateUser],
  );
  const retryBoot = useCallback(() => {
    setError(null);
    setStatus("booting");
    setAttempt((a) => a + 1);
  }, []);

  const askEnv = useCallback((selected: string | null): AskEnv => ({ players: hitters, selected, seasons: ctx.seasons, customPeriods: user.periods, minDate: summary?.minDate ?? null, maxDate: summary?.maxDate ?? null }), [hitters, ctx.seasons, user.periods, summary]);

  const value = useMemo<DataContextValue>(
    () => ({ status, error, progress, notice, setNotice, db, summary, reports, savedAt, lastIngest, version, filters, setFilters, ctx, filter, where, teamLabel, periodText, hitters, sources, user, updateUser, setIdentity, askEnv, acquire, run, loadFiles, loadDemo, clearData, exportBackup, readBackupFile, restoreBackup, retryBoot }),
    [status, error, progress, notice, db, summary, reports, savedAt, lastIngest, version, filters, setFilters, ctx, filter, where, teamLabel, periodText, hitters, sources, user, updateUser, setIdentity, askEnv, acquire, run, loadFiles, loadDemo, clearData, exportBackup, readBackupFile, restoreBackup, retryBoot],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useData(): DataContextValue {
  const c = useContext(Ctx);
  if (!c) throw new Error("useData must be used inside <DataProvider>");
  return c;
}
