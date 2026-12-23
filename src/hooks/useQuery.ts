"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useData } from "@/components/providers/DataProvider";
import type { Row } from "@/lib/ingest";
import type { PitchFilter } from "@/lib/stats/filters";
import { METRIC_IDS, type MetricId } from "@/lib/stats/registry";
import { rosterSql, splitSql, toSplits, type RosterRow, type Split } from "@/lib/profile";

/**
 * Runs SQL against the local database, sharing results between components.
 * Loading is derived (asked-for key ≠ answered key), so rows from an earlier
 * hitter or filter are never shown under a new heading.
 */
export function useQuery<T extends object = Row>(sql: string | null, params?: (string | number)[]) {
  const { status, version, acquire } = useData();
  const [retry, setRetry] = useState(0);
  const p = params?.length ? JSON.stringify(params) : "";
  const key = status === "ready" && sql ? `${version}\u0000${retry}\u0000${sql}\u0000${p}` : null;
  const [res, setRes] = useState<{ key: string | null; data: T[] | null; error: string | null }>({ key: null, data: null, error: null });
  useEffect(() => {
    if (!key || !sql) return;
    let off = false;
    const a = acquire(sql, p ? (JSON.parse(p) as (string | number)[]) : []);
    a.promise.then(
      (data) => !off && setRes({ key, data: data as T[], error: null }),
      (e: unknown) => !off && (e as Error).name !== "AbortError" && setRes({ key, data: null, error: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      off = true;
      a.release();
    };
  }, [key, sql, p, acquire]);
  const fresh = res.key === key;
  return { data: fresh ? res.data : null, error: fresh ? res.error : null, loading: key !== null && !fresh, retry: useCallback(() => setRetry((r) => r + 1), []) };
}

const num = (r: RosterRow): RosterRow => ({ ...r, overall_pa: Number(r.overall_pa), games: Number(r.games) });
/** Per-hitter totals for the active filters (or a given filter). */
export function useRoster(f?: PitchFilter | null, metrics: readonly MetricId[] = METRIC_IDS) {
  const { filter } = useData();
  const sql = useMemo(() => (f === null ? null : rosterSql(f ?? filter, metrics)), [f, filter, metrics]);
  const q = useQuery<RosterRow>(sql);
  const roster = useMemo(() => q.data?.map(num) ?? null, [q.data]);
  return { ...q, roster };
}

/** The hitter and his teammates, split by SQL expressions. */
export function useSplits(hitter: string | null, dims: Record<string, string>, metrics: readonly MetricId[], extra?: string, whereOverride?: string) {
  const { where } = useData();
  const keys = Object.keys(dims).join();
  const sql = splitSql(whereOverride ?? where, hitter, dims, metrics, extra);
  const q = useQuery(sql);
  const splits = useMemo<Map<string, Split> | null>(() => (q.data ? toSplits(q.data, keys ? keys.split(",") : []) : null), [q.data, keys]);
  return { ...q, splits };
}
