/** Shared per-hitter queries. Every screen that shows a player's numbers starts from these two. */
import type { Row } from "@/lib/ingest";
import { overallScope, sqlStr, whereSql, type PitchFilter } from "@/lib/stats/filters";
import { METRIC_IDS, metricCols, readMetric, sumRows, type MetricId } from "@/lib/stats/registry";

export interface RosterRow extends Row {
  batter_name: string;
  /** Completed PA before pitch-type or handedness filters. Used for every "minimum PA" rule. */
  overall_pa: number;
  side: "R" | "L" | "S" | null;
  games: number;
  first_date: string | null;
  last_date: string | null;
}

/** One row per hitter with the numerator and denominator of every metric. */
export function rosterSql(f: PitchFilter, metrics: readonly MetricId[] = METRIC_IDS): string {
  return `WITH q AS (
  SELECT batter_name, count(*) FILTER (WHERE is_pa_terminal_pitch AND pa_is_complete) AS overall_pa,
    CASE WHEN count(DISTINCT batter_side) FILTER (WHERE pa_pitch_seq = 1) > 1
      AND min(CASE WHEN batter_side = 'R' THEN 1 ELSE 0 END) = 0
      AND least(count(*) FILTER (WHERE batter_side = 'R'), count(*) FILTER (WHERE batter_side = 'L')) >= 0.05 * count(*) THEN 'S' ELSE mode(batter_side) END AS side
  FROM enriched_pitches WHERE ${whereSql(overallScope(f))} GROUP BY 1
)
SELECT e.batter_name, any_value(q.overall_pa) AS overall_pa, any_value(q.side) AS side, count(DISTINCT e.game_id) AS games,
  CAST(min(e.game_date) AS VARCHAR) AS first_date, CAST(max(e.game_date) AS VARCHAR) AS last_date,
  ${metricCols(metrics)}
FROM enriched_pitches e JOIN q USING (batter_name)
WHERE ${whereSql(f, "e.")}
GROUP BY 1 ORDER BY overall_pa DESC, 1`;
}

/** Hitter vs everyone else in scope, split by SQL expressions from this codebase (never user text). */
export function splitSql(where: string, hitter: string | null, dims: Record<string, string>, metrics: readonly MetricId[], extra = "TRUE"): string {
  const d = Object.entries(dims).map(([k, e]) => `${e} AS ${k}`);
  return `SELECT ${d.length ? `${d.join(", ")}, ` : ""}${hitter ? `(batter_name = ${sqlStr(hitter)})` : "TRUE"} AS me,
  ${metricCols(metrics)}, count(DISTINCT pa_uid) AS pas
FROM enriched_pitches WHERE ${where} AND (${extra}) GROUP BY ALL`;
}

export interface Split {
  me: Row | null;
  mates: Row | null;
}
/** Rows of splitSql keyed by the joined dimension values. */
export function toSplits(rows: Row[], dims: string[]): Map<string, Split> {
  const m = new Map<string, Split>();
  for (const r of rows) {
    if (dims.some((d) => r[d] === null || r[d] === undefined)) continue;
    const k = dims.map((d) => String(r[d])).join("|");
    const s = m.get(k) ?? { me: null, mates: null };
    s[r.me ? "me" : "mates"] = r;
    m.set(k, s);
  }
  return m;
}

export function matesOf(roster: RosterRow[], hitter: string, metrics: readonly MetricId[]): Row {
  return sumRows(roster.filter((r) => r.batter_name !== hitter), metrics);
}
export const SIDE_LABEL: Record<string, string> = { R: "Bats right", L: "Bats left", S: "Switch hitter" };

export interface MixAdjusted {
  value: number;
  /** What teammates' rates would give if they had seen this hitter's mix of cells. */
  expected: number;
  /** Share of the hitter's chances in cells where teammates have at least 10. */
  coverage: number;
  den: number;
}
/** Direct standardization over split cells (for example counts). Null when under 80% of his chances can be matched. */
export function mixAdjusted(splits: Iterable<Split>, id: MetricId, minMates = 10): MixAdjusted | null {
  let all = 0, den = 0, num = 0, exp = 0;
  for (const s of splits) {
    const me = readMetric(s.me, id), t = readMetric(s.mates, id);
    all += me.den;
    if (!me.den || t.den < minMates) continue;
    den += me.den;
    num += me.num;
    exp += me.den * t.value!;
  }
  return all && den / all >= 0.8 ? { value: num / den, expected: exp / den, coverage: den / all, den } : null;
}
