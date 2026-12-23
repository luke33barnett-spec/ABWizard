/**
 * Report writer. Turns numbers already computed elsewhere (roster rows, scan
 * findings, period changes) into short sections. Fixed sentence templates, no
 * statistics of its own, and sections stay empty rather than reaching.
 */
import { displayName } from "@/lib/baseball";
import { DNA_BARS, percentile, type Trait } from "@/lib/dna";
import { matesOf, type RosterRow } from "@/lib/profile";
import { rateLabel, type Finding } from "@/lib/scanner";
import { enough, evaluate, fmtDiff, fmtMetric, fmtValue, METRICS, readMetric, type MetricId } from "@/lib/stats/registry";
import { describeChanges, type Change, type Sides } from "@/lib/trends";

export interface ReportItem {
  key: string;
  /** Observed tendency. */
  observed: string;
  /** Supporting evidence. */
  evidence: string;
  /** Suggested area of review. */
  review: string;
  finding: Finding | null;
}
export interface ReportContent {
  summary: string;
  strengths: ReportItem[];
  development: ReportItem[];
  counts: ReportItem[];
  twoStrike: ReportItem[];
  sequences: ReportItem[];
  trends: string[];
  video: ReportItem[];
}
export interface ReportInput {
  hitter: string;
  roster: RosterRow[];
  minPA: number;
  traits: Trait[];
  /** null while no scan exists for these filters. */
  findings: Finding[] | null;
  changes: Change[] | null;
  sides: Sides | null;
  limit?: number;
}
const pc = (c: { num: number; den: number }) => `${((c.num / c.den) * 100).toFixed(1)}% (${c.num}/${c.den})`;
export function fromFinding(f: Finding): ReportItem {
  return { key: f.id, observed: `${f.headline}.`, evidence: `${rateLabel(f)}${pc(f.value)} against ${pc(f.comparison)} for ${f.comparison.label}. ${f.evidence} evidence${f.warning ? "; small sample" : ""}.`, review: f.review, finding: f };
}
const REVIEW: Partial<Record<MetricId, [good: string, bad: string]>> = {
  chase: ["Keep the current zone plan; check it holds with two strikes.", "Review the pitches he chased by count and type."],
  zone_contact: ["Look for spots to be more aggressive in the zone.", "Review misses on strikes: timing or path."],
  contact: ["Look at whether contact quality matches contact rate.", "Separate misses on strikes from misses on chases."],
  two_strike_contact: ["Use his two-strike approach as a teaching example.", "Review two-strike misses for pitch recognition."],
  heart_swing: ["Confirm early-count swings are at pitches he can drive.", "Review hittable pitches taken early in the count."],
  hard_hit: ["Find the locations behind his hardest contact.", "Review contact points on weakly hit strikes."],
  avg_ev: ["Find the locations behind his hardest contact.", "Review contact points on weakly hit strikes."],
  bb: ["Keep the current take decisions.", "Look at three-ball and even-count swings off the plate."],
  k: ["Review how he gets to and out of two-strike counts.", "Split strikeouts into looking and swinging, then review each."],
};

export function buildReport(i: ReportInput): ReportContent {
  const n = i.limit ?? 2;
  const me = i.roster.find((r) => r.batter_name === i.hitter);
  const mates = matesOf(i.roster, i.hitter, [...DNA_BARS.map((d) => d.metric), "two_strike_chase", "two_strike_freeze", "ops"]);
  const used = new Set<string>();
  const solid = (i.findings ?? []).filter((f) => f.hitter === i.hitter && f.evidence !== "Exploratory");
  const take = (keep: (f: Finding) => boolean, k: number) => {
    const out = solid.filter((f) => !used.has(f.id) && keep(f)).slice(0, k);
    out.forEach((f) => used.add(f.id));
    return out.map(fromFinding);
  };
  const ranks = DNA_BARS.map((d) => ({ ...d, p: percentile(i.roster, i.hitter, d.metric, i.minPA) })).filter((x) => x.p.pct !== null && METRICS[x.metric].direction !== "neutral");
  const rankItem = (x: (typeof ranks)[number], good: boolean): ReportItem => {
    const t = readMetric(mates, x.metric);
    return { key: `dna:${x.metric}`, observed: `${METRICS[x.metric].name} of ${fmtValue(x.metric, x.p.value.value)} is among the ${good ? "best" : "lowest-ranked"} on the roster.`, evidence: `${fmtMetric(x.p.value)} against ${fmtMetric(t)} for teammates (${fmtDiff(x.metric, x.p.value.value! - t.value!)}). Percentile ${Math.round(x.p.pct!)} among ${x.p.group} hitters.`, review: REVIEW[x.metric]?.[good ? 0 : 1] ?? "Review the matching pitches.", finding: null };
  };
  const good = ranks.filter((x) => x.p.pct! >= 70).sort((a, b) => b.p.pct! - a.p.pct!).map((x) => rankItem(x, true));
  const bad = ranks.filter((x) => x.p.pct! <= 30).sort((a, b) => a.p.pct! - b.p.pct!).map((x) => rankItem(x, false));
  // One roster-wide rank first, then the specific situations behind it.
  const strengths = [...good.slice(0, Math.ceil(n / 2)), ...take((f) => f.tone === "strength", n)].slice(0, n);
  const development = [...bad.slice(0, Math.ceil(n / 2)), ...take((f) => f.tone === "concern" && f.group !== "sequence" && f.group !== "recent", n)].slice(0, n);
  if (strengths.length < n) strengths.push(...good.slice(Math.ceil(n / 2), Math.ceil(n / 2) + n - strengths.length));
  if (development.length < n) development.push(...bad.slice(Math.ceil(n / 2), Math.ceil(n / 2) + n - development.length));
  const twoStrike: ReportItem[] = (["two_strike_contact", "two_strike_chase", "two_strike_freeze"] as MetricId[]).flatMap((m) => {
    const v = readMetric(me, m), t = readMetric(mates, m);
    if (!enough(v) || t.value === null) return [];
    const d = v.value! - t.value;
    const e = evaluate(m, d);
    return [{ key: `2k:${m}`, observed: `${METRICS[m].name} is ${fmtValue(m, v.value)}, ${Math.abs(d) < 0.03 ? "in line with" : d > 0 ? "above" : "below"} teammates.`, evidence: `${fmtMetric(v)} against ${fmtMetric(t)} (${fmtDiff(m, d)}).`, review: e < 0 && Math.abs(d) >= 0.03 ? "Review two-strike pitches in this group." : "No specific review needed.", finding: null }];
  });
  const counts = take((f) => f.topic === "count" || f.topic === "decisions" || f.topic === "freeze", n);
  const sequences = take((f) => f.topic === "sequence" || f.topic === "velocity", n);
  const video = solid.filter((f) => f.tone === "concern").slice(0, n + 1).map(fromFinding);
  const ops = readMetric(me, "ops"), chase = readMetric(me, "chase"), hh = readMetric(me, "hard_hit");
  const tr = i.traits.map((t) => t.label.toLowerCase());
  const bits = [`${displayName(i.hitter)} has a ${fmtValue("ops", ops.value)} OPS over ${me?.overall_pa ?? 0} tracked plate appearances, with a ${fmtMetric(chase)} chase rate and a ${fmtMetric(hh)} hard-hit rate.`];
  if (tr.length) bits.push(`Descriptors that apply: ${tr.join("; ")}.`);
  if (me && me.overall_pa < i.minPA) bits.push(`This is under the ${i.minPA}-PA minimum, so read every number as early information.`);
  return { summary: bits.join(" "), strengths, development, counts, twoStrike, sequences, trends: i.changes && i.sides ? describeChanges(i.changes, i.sides) : [], video };
}
