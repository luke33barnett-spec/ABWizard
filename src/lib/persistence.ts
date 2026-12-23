/**
 * Promise wrapper over IndexedDB (database "abwizard", version 1, one key/value
 * store). The database version is deliberately unchanged from v1 of the app, so
 * opening it can never trigger a blocking or destructive upgrade.
 *
 * Keys
 *   dataset-snapshot-v2  written by app v1. Read-only here; left in place so v1 still works.
 *   dataset-snapshot-v3  written by app v2 (same CSV layout, more columns).
 *   user-data-v1         identities, periods, notes, reports, preferences.
 *   scan-cache-v1        last Auto-Scout results, keyed by dataset + filters.
 */
const DB_NAME = "abwizard";
const STORE = "kv";

let opening: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("This browser has no local database (IndexedDB)."));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => {
      req.result.onclose = () => (opening = null);
      resolve(req.result);
    };
    req.onerror = () => reject(req.error ?? new Error("Could not open the local database."));
  }).catch((e) => {
    opening = null;
    throw e;
  });
  return opening;
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    // Resolve on commit, not on request success, so "saved" really means saved.
    t.oncomplete = () => resolve(req.result as T);
    t.onabort = () => reject(t.error ?? new Error("The browser cancelled the save."));
    t.onerror = () => reject(t.error);
  });
}

export const idbGet = <T>(key: string) => tx<T | undefined>("readonly", (s) => s.get(key));
export const idbPut = (key: string, value: unknown) => tx<unknown>("readwrite", (s) => s.put(value, key)).then(() => undefined);
export const idbDelete = (key: string) => tx<unknown>("readwrite", (s) => s.delete(key)).then(() => undefined);

export function describeStorageError(e: unknown): string {
  const name = e instanceof DOMException ? e.name : "";
  if (name === "QuotaExceededError") return "This browser is out of storage space, so the change was not saved. Free some space, or export a backup.";
  return e instanceof Error ? e.message : String(e);
}

export async function gzip(bytes: Uint8Array): Promise<{ data: Uint8Array; gz: boolean }> {
  if (typeof CompressionStream === "undefined") return { data: bytes, gz: false };
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("gzip"));
  return { data: new Uint8Array(await new Response(stream).arrayBuffer()), gz: true };
}
export async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
