/** Period-to-period comparison of one hitter's plate appearances. Works on perPaSql rows, so every view shares one query. */
import type { Row } from "@/lib/ingest";
import { diffInterval } from "@/lib/stats/math";
import { enough, evaluate, fmtMetric, fmtDiff, METRICS, readMetric, sumRows, type MetricId, type MetricValue } from "@/lib/stats/registry";

export const TREND_METRICS: MetricId[] = ["chase", "whiff", "contact", "zone_contact", "first_pitch_swing", "heart_swing", "k", "bb", "hard_hit", "avg_ev", "ops", "decision_diff"];

export type Cut = { kind: "halves" } | { kind: "recent"; n: number } | { kind: "date"; date: string } | { kind: "ranges"; a: [string, string]; b: [string, string]; labels?: [string, string] };
export interface Sides { a: Row[]; b: Row[]; aLabel: string; bLabel: string }
/** `a` is the earlier side, `b` the later one. Undated plate appearances only count toward halves and recency. */
export function cutRows(rows: Row[], c: Cut): Sides {
  const done = rows.filter((r) => r.done);
  if (c.kind === "halves") {
    const mid = done[Math.floor(done.length / 2)];
    const i = mid ? rows.indexOf(mid) : 0;
    return { a: rows.slice(0, i), b: rows.slice(i), aLabel: "First half", bLabel: "Second half" };
  }
  if (c.kind === "recent") {
    const at = (k: number) => (k <= 0 ? rows.length : done.length >= k ? rows.indexOf(done[done.length - k]) : 0);
    return { a: done.length > c.n ? rows.slice(at(c.n * 2), at(c.n)) : [], b: rows.slice(at(c.n)), aLabel: `Previous ${c.n} PA`, bLabel: `Last ${c.n} PA` };
  }
  const d = (r: Row) => String(r.d ?? "");
  if (c.kind === "date") return { a: rows.filter((r) => d(r) && d(r) < c.date), b: rows.filter((r) => d(r) >= c.date), aLabel: "Before", bLabel: "On or after" };
  const inside = ([from, to]: [string, string]) => rows.filter((r) => d(r) && (!from || d(r) >= from) && (!to || d(r) <= to));
  return { a: inside(c.a), b: inside(c.b), aLabel: c.labels?.[0] ?? "Range 1", bLabel: c.labels?.[1] ?? "Range 2" };
}

export interface Change { metric: MetricId; a: MetricValue; b: MetricValue; diff: number | null; interval: { lo: number; hi: number } | null; clear: boolean; enough: boolean }
export function changes(s: Sides, metrics: readonly MetricId[] = TREND_METRICS): Change[] {
  const ra = sumRows(s.a, metrics), rb = sumRows(s.b, metrics);
  return metrics.map((m) => {
    const a = readMetric(ra, m), b = readMetric(rb, m);
    const interval = METRICS[m].kind === "rate" ? diffInterval(b.num, b.den, a.num, a.den) : null;
    return { metric: m, a, b, diff: a.value === null || b.value === null ? null : b.value - a.value, interval, clear: Boolean(interval && (interval.lo > 0 || interval.hi < 0)), enough: enough(a) && enough(b) };
  });
}
const lower = (s: string) => (/^(Previous|Last|First|Second|Before|On)/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

/** Plain description of what moved. Observations only: no cause, no forecast. */
export function describeChanges(cs: Change[], s: Sides): string[] {
  const moved = cs.filter((c) => c.enough && c.clear).sort((x, y) => Math.abs(y.diff!) - Math.abs(x.diff!)).slice(0, 4);
  const out = moved.map((c) => {
    const e = evaluate(c.metric, c.diff);
    return `${METRICS[c.metric].name} ${c.diff! > 0 ? "rose" : "fell"} from ${fmtMetric(c.a)} to ${fmtMetric(c.b)} (${fmtDiff(c.metric, c.diff)})${e ? `, ${e > 0 ? "better" : "worse"} for the hitter` : ""}.`;
  });
  if (out.length) return out;
  return [cs.some((c) => c.enough) ? `No rate moved by more than chance could explain between ${lower(s.aLabel)} and ${lower(s.bLabel)}.` : "Too few chances in one of the periods to describe a change."];
}
