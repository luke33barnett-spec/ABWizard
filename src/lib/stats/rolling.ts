/** Rolling windows over a hitter's plate appearances or games, oldest to newest. */
import type { Row } from "@/lib/ingest";
import { Binder, whereBound, type PitchFilter } from "@/lib/stats/filters";
import { baseMetrics, metricCols, readMetric, sumRows, type MetricId, type MetricValue } from "@/lib/stats/registry";

export interface RollingPoint {
  /** Position of the window's last unit, 1-based. */
  at: number;
  date: string | null;
  from: string | null;
  value: MetricValue;
}

/** One row per PA with metric numerators/denominators, oldest first. */
export function perPaSql(f: PitchFilter, metrics: readonly MetricId[], b: Binder): string {
  return `SELECT pa_uid, CAST(any_value(game_date) AS VARCHAR) AS d, any_value(game_id) AS g, bool_or(pa_is_complete) AS done, ${metricCols(metrics)}
    FROM enriched_pitches WHERE ${whereBound(f, b)} GROUP BY pa_uid ORDER BY any_value(game_date), any_value(game_id), any_value(inning), any_value(pa_of_inning)`;
}

/** Collapses PA rows into game rows. */
export function toGames(rows: Row[], metrics: readonly MetricId[]): Row[] {
  const by = new Map<string, Row[]>();
  for (const r of rows) by.set(String(r.g), [...(by.get(String(r.g)) ?? []), r]);
  return [...by.values()].map((rs) => ({ ...sumRows(rs, metrics), d: rs[0].d, g: rs[0].g, done: true }));
}

/**
 * Each point is the pooled rate of the last `size` units ending there. Nothing
 * is drawn until a full window exists. Incomplete PAs contribute their pitches
 * but do not count toward the window size.
 */
export function rolling(rows: Row[], id: MetricId, size: number): RollingPoint[] {
  const base = baseMetrics([id]);
  if (base.some((x) => x === "max_ev")) throw new Error("Maximums do not roll.");
  const cols = base.flatMap((x) => [`${x}_n`, `${x}_d`]);
  const acc: Record<string, number> = Object.fromEntries(cols.map((c) => [c, 0]));
  const add = (r: Row, sign: 1 | -1) => cols.forEach((c) => (acc[c] += sign * Number(r[c] ?? 0)));
  const out: RollingPoint[] = [];
  let start = 0;
  let count = 0;
  let index = 0;
  for (const r of rows) {
    add(r, 1);
    if (!r.done) continue;
    count++;
    index++;
    while (count > size) {
      const old = rows[start++];
      add(old, -1);
      if (old.done) count--;
    }
    if (count === size) out.push({ at: index, date: (r.d as string) ?? null, from: (rows[start].d as string) ?? null, value: readMetric({ ...acc }, id) });
  }
  return out;
}
