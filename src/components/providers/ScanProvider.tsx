"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useData } from "@/components/providers/DataProvider";
import { idbGet, idbPut } from "@/lib/persistence";
import { runScan, type ScanProgress, type ScanResult } from "@/lib/scanner";

const KEY = "scan-cache-v1";
const KEEP = 12;
type Saved = { key: string; result: ScanResult }[];
interface ScanCtx {
  result: ScanResult | null;
  progress: ScanProgress | null;
  running: boolean;
  error: string | null;
  start: () => void;
  cancel: () => void;
}
const Ctx = createContext<ScanCtx | null>(null);

/** One team-wide scan per dataset + filters, kept while moving between pages and across visits. */
export function ScanProvider({ children }: { children: ReactNode }) {
  const { db, version, where, filters, status } = useData();
  const key = `4|${version}|${filters.minN}|${where}`;
  const [saved, setSaved] = useState<Saved>([]);
  const [live, setLive] = useState<{ key: string; progress: ScanProgress | null; error: string | null } | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const savedRef = useRef<Saved>([]);
  useEffect(() => {
    idbGet<Saved>(KEY).then((s) => {
      if (Array.isArray(s)) {
        savedRef.current = s;
        setSaved(s);
      }
    }, () => undefined);
    return () => ctrl.current?.abort();
  }, []);

  const start = useCallback(() => {
    if (!db || status !== "ready") return;
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setLive({ key, progress: { done: 0, total: 1, label: "Starting", findings: [] }, error: null });
    runScan((sql, o) => db.run(sql, [], o), { where, minN: filters.minN, signal: c.signal, onProgress: (progress) => !c.signal.aborted && setLive({ key, progress, error: null }) }).then(
      (result) => {
        if (c.signal.aborted) return;
        const next = [{ key, result }, ...savedRef.current.filter((s) => s.key !== key)].slice(0, KEEP);
        savedRef.current = next;
        setSaved(next);
        setLive(null);
        void idbPut(KEY, next).catch(() => undefined); // a cache: losing it costs one rescan
      },
      (e: unknown) => !c.signal.aborted && setLive({ key, progress: null, error: e instanceof Error ? e.message : String(e) }),
    );
  }, [db, key, where, filters.minN, status]);
  const cancel = useCallback(() => {
    ctrl.current?.abort();
    setLive(null);
  }, []);
  // A scan for filters no longer on screen is wasted work.
  useEffect(() => () => ctrl.current?.abort(), [key]);

  const value = useMemo<ScanCtx>(() => {
    const mine = live?.key === key ? live : null;
    return { result: saved.find((s) => s.key === key)?.result ?? null, progress: mine?.progress ?? null, running: Boolean(mine?.progress), error: mine?.error ?? null, start, cancel };
  }, [saved, live, key, start, cancel]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
/** `auto` starts the scan when no cached result exists for the current filters. */
export function useScan(auto = false): ScanCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useScan must be used inside <ScanProvider>");
  const { result, running, error, start } = c;
  const { status } = useData();
  useEffect(() => {
    if (!auto || result || running || error || status !== "ready") return;
    const t = setTimeout(start, 600); // let the page's own queries go first
    return () => clearTimeout(t);
  }, [auto, result, running, error, start, status]);
  return c;
}
