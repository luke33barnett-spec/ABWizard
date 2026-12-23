/**
 * Auto-Scout. A fixed list of checks splits pitches into cells (count × pitch
 * family, previous pitch → this pitch, …) and compares one registry metric per
 * hitter per cell with either his teammates in the same cell or his own other
 * comparable pitches.
 *
 * How it stays fast: the filtered pitches are copied once into a narrow working
 * table; checks that share the same split share one GROUP BY; teammates and
 * own-baseline comparisons are then done in memory. All SQL runs in the DuckDB
 * worker at background priority, one small query at a time, so screens keep
 * responding and a scan can be cancelled between any two checks.
 *
 * How it stays honest (docs/METHODOLOGY.md → Auto-Scout):
 *  - the comparison group never contains the pitches being tested
 *  - p-values are adjusted across every cell tested (Benjamini–Hochberg)
 *  - evidence is labelled Strong / Moderate / Exploratory, and tiny cells are not tested
 */
import { PITCH_GROUP_PLURAL, PITCH_GROUP_SINGULAR, PITCH_TYPE_GROUP, PITCH_TYPE_PLURAL, PITCH_TYPE_SINGULAR } from "@/lib/baseball";
import type { Row } from "@/lib/ingest";
import { sqlStr } from "@/lib/stats/filters";
import { bhAdjust, twoPropP, wilson } from "@/lib/stats/math";
import { evaluate, METRICS, type MetricId } from "@/lib/stats/registry";

export const FINDING_GROUPS = [
  { id: "decisions", label: "Swing decisions", blurb: "First pitch, takes and swings that stand out" },
  { id: "count", label: "Count tendencies", blurb: "Swing and take habits by count and pitch family" },
  { id: "freeze", label: "Freeze tendencies", blurb: "Strikes he takes" },
  { id: "pitch-type", label: "Pitch-type vulnerabilities", blurb: "Pitches he misses or expands for" },
  { id: "chase", label: "Chase triggers", blurb: "Situations that pull him out of the zone" },
  { id: "velocity", label: "Velocity vulnerabilities", blurb: "Raw velocity and speed changes" },
  { id: "sequence", label: "Sequence tendencies", blurb: "How the previous pitch changes the next one" },
  { id: "contact", label: "Contact quality", blurb: "Where contact is weak or loud" },
  { id: "strengths", label: "Positive strengths", blurb: "Where he beats the comparison" },
  { id: "recent", label: "Recent changes", blurb: "Last 50 plate appearances against everything before" },
] as const;
export type FindingGroup = (typeof FINDING_GROUPS)[number]["id"];
export type Evidence = "Strong" | "Moderate" | "Exploratory";
export interface Counted {
  num: number;
  den: number;
}

interface Probe {
  id: string;
  topic: Exclude<FindingGroup, "strengths">;
  metric: MetricId;
  dims: string[]; // SQL expressions
  scope?: string;
  /** Indexes of dims that also define his own baseline. */
  selfDims?: number[];
  selfScope?: string;
  primary: "peer" | "self";
  minDen?: number;
  subject: (d: string[]) => string;
  /** Overlapping checks that would say the same thing; only the best of a family is kept. */
  family?: (d: string[]) => string;
  familyFlip?: boolean;
  review: (d: string[]) => string;
}

const group = (v: string) => PITCH_GROUP_PLURAL[v] ?? v.toLowerCase();
const ptype = (v: string) => PITCH_TYPE_PLURAL[v] ?? v;
const group1 = (v: string) => PITCH_GROUP_SINGULAR[v] ?? v.toLowerCase();
const ptype1 = (v: string) => PITCH_TYPE_SINGULAR[v] ?? v;
const an = (s: string) => (/^[aeiou]/i.test(s) ? `an ${s}` : `a ${s}`);
const loc = (v: string) => v.toLowerCase().replace(/^(up|down)-(in|away)$/, "$1-and-$2").replace("middle-middle", "middle-middle");
const bucketPhrase: Record<string, string> = {
  "First Pitch": "on the first pitch", "Hitter Ahead": "when ahead in the count", Even: "in even counts", "Pitcher Ahead": "when behind in the count", Full: "in full counts",
};
const BUCKET: Record<string, string> = {
  "0-0": "First Pitch", "1-0": "Hitter Ahead", "2-0": "Hitter Ahead", "3-0": "Hitter Ahead", "2-1": "Hitter Ahead", "3-1": "Hitter Ahead", "1-1": "Even", "2-2": "Even", "0-1": "Pitcher Ahead", "0-2": "Pitcher Ahead", "1-2": "Pitcher Ahead", "3-2": "Full",
};
const hs = (s: string) => s.split("").map((c) => (c === "H" ? "fastball" : "soft")).join(" → ");
const elevated = (v: string, t: string) => (v === "Up" ? `an elevated ${ptype1(t)}` : v === "Down" ? `a low ${ptype1(t)}` : an(ptype1(t)));
const LOC = "loc_vertical || '-' || loc_horizontal_rel";
const PREV_LOC = "prev_loc_vertical || '-' || prev_loc_horizontal_rel";
const SHIFT = "CASE WHEN velo_delta_from_prev <= -8 THEN '8+ mph slower' WHEN velo_delta_from_prev >= 8 THEN '8+ mph harder' END";
const FBV = "CASE WHEN pitch_group = 'Fastball' AND rel_speed IS NOT NULL THEN CASE WHEN rel_speed >= 95 THEN '95+ mph' WHEN rel_speed >= 92 THEN '92–94.9 mph' WHEN rel_speed >= 88 THEN '88–91.9 mph' ELSE 'under 88 mph' END END";
const RECENT = "CASE WHEN pa_recency <= 50 THEN 'last 50' END";
const watch = (what: string) => `Watch the matching pitches together and talk through ${what}.`;
const PLAN = "what he was looking for in those spots";

const PROBES: Probe[] = [
  // Count
  { id: "count-group-swing", topic: "count", metric: "swing", primary: "peer", dims: ["count_str", "pitch_group"], selfDims: [1], selfScope: "TRUE", subject: ([c, g]) => `${group(g)} in ${c} counts`, family: ([c, g]) => `approach|${g}|${BUCKET[c] ?? c}`, review: ([c]) => watch(`his plan in ${c}`) },
  { id: "bucket-group-swing", topic: "count", metric: "swing", primary: "peer", dims: ["count_bucket", "pitch_group"], selfDims: [1], selfScope: "TRUE", subject: ([b, g]) => `${group(g)} ${bucketPhrase[b] ?? b}`, family: ([b, g]) => `approach|${g}|${b}`, review: () => watch(PLAN) },
  { id: "count-type-swing", topic: "count", metric: "swing", primary: "peer", minDen: 12, dims: ["count_str", "pitch_type"], selfDims: [1], selfScope: "TRUE", subject: ([c, t]) => `${ptype(t)} in ${c} counts`, family: ([c, t]) => `approach|${PITCH_TYPE_GROUP[t] ?? t}|${BUCKET[c] ?? c}`, review: ([c]) => watch(`his plan in ${c}`) },
  { id: "after-first-pitch-k", topic: "count", metric: "k", primary: "peer", dims: ["CASE pa_first_pitch_call WHEN 'StrikeCalled' THEN 'taking a first-pitch strike' WHEN 'StrikeSwinging' THEN 'missing the first pitch' WHEN 'FoulBall' THEN 'fouling off the first pitch' WHEN 'BallCalled' THEN 'getting ahead 1-0' END"], selfScope: "TRUE", subject: ([r]) => `plate appearances after ${r}`, review: () => watch("how the at-bat changes after that first pitch") },
  // Decisions
  { id: "first-pitch-swing", topic: "decisions", metric: "swing", primary: "peer", scope: "count_str = '0-0'", dims: ["pitch_group"], selfDims: [0], selfScope: "TRUE", subject: ([g]) => `first-pitch ${group(g)}`, family: ([g]) => `approach|${g}|First Pitch`, review: () => watch("his first-pitch plan") },
  { id: "first-pitch-heart", topic: "decisions", metric: "heart_take", primary: "peer", scope: "count_str = '0-0'", dims: ["pitch_group"], selfDims: [0], selfScope: "TRUE", subject: ([g]) => `first-pitch ${group(g)} over the heart of the plate`, family: ([g]) => `approach|${g}|First Pitch`, familyFlip: true, review: () => watch("whether those were takes by plan") },
  { id: "ahead-heart", topic: "decisions", metric: "heart_take", primary: "peer", scope: "count_bucket = 'Hitter Ahead'", dims: [], selfScope: "TRUE", subject: () => "pitches over the heart of the plate when ahead in the count", review: () => watch("which pitch he was sitting on when ahead") },
  { id: "two-outs-swing", topic: "decisions", metric: "swing", primary: "self", dims: ["CASE WHEN outs = 2 THEN 'with two outs' END"], selfScope: "TRUE", subject: ([s]) => `pitches ${s}`, review: () => watch("whether his approach is meant to change with two outs") },
  // Freeze
  { id: "count-group-freeze", topic: "freeze", metric: "freeze", primary: "peer", dims: ["count_str", "pitch_group"], selfDims: [1], selfScope: "TRUE", subject: ([c, g]) => `in-zone ${group(g)} in ${c} counts`, family: ([c, g]) => `approach|${g}|${BUCKET[c] ?? c}`, familyFlip: true, review: ([c]) => watch(`what he was looking for in ${c}`) },
  { id: "bucket-group-freeze", topic: "freeze", metric: "freeze", primary: "peer", dims: ["count_bucket", "pitch_group"], selfDims: [1], selfScope: "TRUE", subject: ([b, g]) => `in-zone ${group(g)} ${bucketPhrase[b] ?? b}`, family: ([b, g]) => `approach|${g}|${b}`, familyFlip: true, review: () => watch(PLAN) },
  { id: "two-strike-type-freeze", topic: "freeze", metric: "freeze", primary: "peer", scope: "two_strikes", dims: ["pitch_type"], selfDims: [0], selfScope: "TRUE", subject: ([t]) => `in-zone ${ptype(t)} with two strikes`, family: ([t]) => `freeze2k|${t}`, review: ([t]) => watch(`how early he recognizes the ${ptype1(t)}`) },
  { id: "two-strike-loc-freeze", topic: "freeze", metric: "freeze", primary: "peer", scope: "two_strikes", dims: [LOC], subject: ([l]) => `${loc(l)} strikes with two strikes`, family: ([l]) => `freeze2kloc|${l}`, review: () => watch("how he covers that part of the plate with two strikes") },
  { id: "freeze-after-prev", topic: "freeze", metric: "freeze", primary: "self", dims: ["prev_pitch_group", "pitch_group"], selfDims: [1], selfScope: "prev_pitch_group IS NOT NULL", subject: ([pg, g]) => `in-zone ${group(g)} right after ${an(group1(pg))}`, review: () => watch("what the previous pitch had him looking for") },
  { id: "k-looking", topic: "freeze", metric: "k_looking", primary: "peer", dims: [], minDen: 40, subject: () => "plate appearances", review: () => watch("each called third strike") },
  { id: "repeat-look-freeze", topic: "freeze", metric: "freeze", primary: "self", dims: ["CASE WHEN times_faced >= 2 THEN 'the second time or later against the same pitcher in a game' END"], selfScope: "TRUE", subject: ([s]) => `in-zone pitches ${s}`, review: () => watch("what he takes from the first look at a pitcher") },
  // Pitch type
  { id: "type-whiff", topic: "pitch-type", metric: "whiff", primary: "peer", dims: ["pitch_type"], minDen: 15, selfScope: "TRUE", subject: ([t]) => ptype(t), family: ([t]) => `whiff|${t}`, review: ([t]) => watch(`his timing and swing path on the ${ptype1(t)}`) },
  { id: "hand-type-whiff", topic: "pitch-type", metric: "whiff", primary: "peer", dims: ["pitcher_throws", "pitch_type"], minDen: 15, selfDims: [1], selfScope: "TRUE", subject: ([h, t]) => `${ptype(t)} from ${h}HP`, family: ([, t]) => `whiff|${t}`, review: ([h, t]) => watch(`how he sees the ${ptype1(t)} out of a ${h}HP's hand`) },
  { id: "two-strike-whiff", topic: "pitch-type", metric: "whiff", primary: "peer", scope: "two_strikes", dims: ["pitch_type"], selfDims: [0], selfScope: "TRUE", subject: ([t]) => `${ptype(t)} with two strikes`, family: ([t]) => `whiff|${t}`, review: ([t]) => watch(`his two-strike approach to the ${ptype1(t)}`) },
  { id: "two-strike-foul", topic: "contact", metric: "foul", primary: "peer", scope: "two_strikes", dims: ["pitch_group"], selfDims: [0], selfScope: "TRUE", subject: ([g]) => `two-strike ${group(g)}`, review: () => watch("how he extends two-strike at-bats") },
  // Chase
  { id: "bucket-group-chase", topic: "chase", metric: "chase", primary: "peer", dims: ["count_bucket", "pitch_group"], selfDims: [1], selfScope: "TRUE", subject: ([b, g]) => `${group(g)} out of the zone ${bucketPhrase[b] ?? b}`, family: ([b, g]) => `chase|${g}|${b}`, review: () => watch("where those pitches started and when he committed") },
  { id: "hand-group-chase", topic: "chase", metric: "chase", primary: "peer", dims: ["pitcher_throws", "pitch_group"], selfDims: [1], selfScope: "TRUE", subject: ([h, g]) => `${group(g)} out of the zone from ${h}HP`, review: ([h]) => watch(`what he sees from ${h}HP`) },
  { id: "two-strike-chase-loc", topic: "chase", metric: "chase", primary: "peer", scope: "two_strikes", dims: [LOC], subject: ([l]) => `${loc(l)} pitches off the plate with two strikes`, review: () => watch("how far he is willing to expand there with two strikes") },
  { id: "after-prev-result-chase", topic: "chase", metric: "chase", primary: "self", scope: "prev_pitch_call IS NOT NULL", dims: ["CASE WHEN prev_pitch_call = 'StrikeSwinging' THEN 'swinging through a pitch' WHEN prev_in_zone AND NOT prev_is_swing THEN 'taking a pitch in the zone' WHEN NOT prev_is_swing THEN 'taking a ball' WHEN prev_pitch_call = 'FoulBall' THEN 'a foul ball' END"], selfScope: "prev_pitch_call IS NOT NULL", subject: ([r]) => `pitches out of the zone right after ${r}`, review: () => watch("how he resets between pitches") },
  { id: "risp-chase", topic: "chase", metric: "chase", primary: "self", scope: "risp IS NOT NULL", dims: ["CASE WHEN risp THEN 'with runners in scoring position' END"], selfScope: "risp IS NOT NULL", subject: ([s]) => `pitches out of the zone ${s}`, review: () => watch("his plan with runners in scoring position") },
  { id: "late-innings-chase", topic: "chase", metric: "chase", primary: "self", dims: ["CASE WHEN inning >= 7 THEN 'from the 7th inning on' END"], selfScope: "TRUE", subject: ([s]) => `pitches out of the zone ${s}`, review: () => watch("late-game at-bats against relievers") },
  // Velocity
  { id: "fb-velo-whiff", topic: "velocity", metric: "whiff", primary: "peer", dims: [FBV], minDen: 12, selfScope: "pitch_group = 'Fastball'", subject: ([v]) => `fastballs ${v}`, family: ([v]) => `fbv|${v}`, review: () => watch("when his swing starts against that velocity") },
  { id: "fb-velo-chase", topic: "velocity", metric: "chase", primary: "peer", dims: [FBV], minDen: 12, selfScope: "pitch_group = 'Fastball'", subject: ([v]) => `fastballs ${v} out of the zone`, review: () => watch("how early he has to decide against that velocity") },
  { id: "velo-shift-whiff", topic: "velocity", metric: "whiff", primary: "self", dims: [SHIFT, "pitch_group"], selfDims: [1], selfScope: "TRUE", subject: ([d, g]) => `${group(g)} ${d} than the pitch before`, review: () => watch("his timing after a change of speed") },
  { id: "velo-shift-chase", topic: "velocity", metric: "chase", primary: "self", dims: [SHIFT, "pitch_group"], selfDims: [1], selfScope: "TRUE", subject: ([d, g]) => `${group(g)} out of the zone ${d} than the pitch before`, review: () => watch("his timing after a change of speed") },
  // Sequence
  { id: "pair-chase", topic: "sequence", metric: "chase", primary: "self", dims: ["prev_pitch_type", "prev_loc_vertical", "pitch_type", "loc_vertical"], selfDims: [2, 3], selfScope: "TRUE", subject: ([pt, pv, t, v]) => `${v === "Middle" ? "" : `${v.toLowerCase()} `}${ptype(t)} out of the zone right after ${elevated(pv, pt)}`, family: ([pt, pv, t]) => `pair|${pt}|${pv}|${t}`, review: ([pt, , t]) => watch(`the ${ptype1(pt)} → ${ptype1(t)} pair`) },
  { id: "pair-putaway-chase", topic: "sequence", metric: "chase", primary: "self", scope: "count_str IN ('0-2','1-2')", dims: ["prev_pitch_type", "prev_loc_vertical", "pitch_type", LOC], selfDims: [2, 3], selfScope: "count_str IN ('0-2','1-2')", subject: ([pt, pv, t, l]) => `${loc(l)} 0-2 and 1-2 ${ptype(t)} right after ${elevated(pv, pt)}`, family: ([pt, pv, t]) => `pair|${pt}|${pv}|${t}`, review: ([pt, , t]) => watch(`the ${ptype1(pt)} → ${ptype1(t)} pair`) },
  { id: "pair-whiff", topic: "sequence", metric: "whiff", primary: "self", dims: ["prev_pitch_type", "pitch_type"], selfDims: [1], selfScope: "TRUE", subject: ([pt, t]) => `${ptype(t)} right after ${an(ptype1(pt))}`, review: ([pt, t]) => watch(`the ${ptype1(pt)} → ${ptype1(t)} pair`) },
  { id: "location-shift-chase", topic: "sequence", metric: "chase", primary: "self", dims: [PREV_LOC, LOC], selfDims: [1], selfScope: "TRUE", subject: ([a, b]) => `${loc(b)} pitches out of the zone right after one ${loc(a)}`, review: () => watch("how the first location sets up the second") },
  { id: "hs3-whiff", topic: "sequence", metric: "whiff", primary: "self", dims: ["seq_hs_3", "hard_soft"], selfDims: [1], selfScope: "TRUE", subject: ([s]) => `the last pitch of a ${hs(s)} sequence`, review: () => watch("how the first two pitches set up the third") },
  { id: "open3-k-weak", topic: "sequence", metric: "k_or_weak", primary: "self", scope: "pa_pitch_count >= 3", dims: ["CASE WHEN length(pa_first3_hs) = 3 AND NOT contains(pa_first3_hs, '?') THEN pa_first3_hs END"], selfScope: "pa_pitch_count >= 3", subject: ([s]) => `plate appearances that open ${hs(s)}`, review: () => watch("how pitchers start him") },
  // Contact
  { id: "damage-bucket-group", topic: "contact", metric: "hard_hit", primary: "peer", dims: ["count_bucket", "pitch_group"], selfScope: "TRUE", subject: ([b, g]) => `${group(g)} put in play ${bucketPhrase[b] ?? b}`, review: () => watch("which swings produced that contact") },
  { id: "damage-type", topic: "contact", metric: "hard_hit", primary: "peer", dims: ["pitch_type"], selfScope: "TRUE", minDen: 12, subject: ([t]) => `${ptype(t)} put in play`, review: () => watch("which swings produced that contact") },
  { id: "weak-loc", topic: "contact", metric: "weak_contact", primary: "peer", dims: [LOC], selfScope: "TRUE", minDen: 12, subject: ([l]) => `${loc(l)} pitches put in play`, review: () => watch("whether those are pitches he wants to swing at early in the count") },
  // Recent changes: last 50 PA vs his own earlier pitches
  ...(["chase", "whiff", "zone_contact", "heart_swing", "first_pitch_swing", "hard_hit", "k", "bb"] as MetricId[]).map((metric): Probe => ({
    id: `recent-${metric}`, topic: "recent", metric, primary: "self", dims: [RECENT], selfScope: "TRUE", minDen: 15, subject: () => "", review: () => watch("what changed, and whether it was intended"),
  })),
];
export const CHECK_COUNT = PROBES.length;

export interface Finding {
  id: string;
  probeId: string;
  group: FindingGroup;
  topic: FindingGroup;
  hitter: string;
  metric: MetricId;
  headline: string;
  value: Counted;
  comparison: Counted & { kind: "teammates" | "self"; label: string };
  /** The other comparison, when there is one. */
  secondary: (Counted & { label: string }) | null;
  delta: number;
  interval: { lo: number; hi: number };
  p: number;
  q: number;
  evidence: Evidence;
  warning: string | null;
  tone: "strength" | "concern" | "habit";
  pas: number;
  /** Opportunities per 100 of the hitter's PAs. */
  per100: number;
  score: number;
  review: string;
  dims: string[];
  /** SQL condition for the cell (no hitter, no global filters). Built only from this file and escaped values. */
  cellSql: string;
}

export interface ScanProgress {
  done: number;
  total: number;
  label: string;
  findings: Finding[];
}
export interface ScanResult {
  findings: Finding[];
  checks: number;
  cells: number;
  hitters: number;
  failed: string[];
  ms: number;
  at: string;
}
export interface ScanOptions {
  where: string;
  minN: number;
  signal?: AbortSignal;
  onProgress?: (p: ScanProgress) => void;
}
export type ScanRun = (sql: string, opts?: { signal?: AbortSignal; background?: boolean }) => Promise<Row[]>;

/** Working-table columns (everything any check needs). */
const COLS = [
  "batter_name", "pa_uid", "pitcher_throws", "inning", "outs", "risp", "count_str", "count_bucket", "two_strikes", "pitch_type", "pitch_group", "hard_soft", "rel_speed", "pitch_call",
  "is_decision", "is_swing", "is_take", "is_whiff", "is_contact", "is_foul", "is_in_play", "is_called_strike", "has_ev", "exit_speed", "launch_angle", "in_zone", "attack_zone", "loc_vertical", "loc_horizontal_rel",
  "prev_pitch_type", "prev_pitch_group", "prev_pitch_call", "prev_is_swing", "prev_in_zone", "prev_loc_vertical", "prev_loc_horizontal_rel", "velo_delta_from_prev", "seq_hs_3",
  "is_pa_terminal_pitch", "pa_is_complete", "pa_is_k", "pa_is_k_looking", "pa_is_bb", "pa_pitch_count", "pa_first_pitch_call", "pa_first3_hs", "pa_recency", "times_faced",
];

interface Agg {
  key: string;
  dims: string[];
  scope: string;
  metrics: Set<MetricId>;
}
const aggKey = (dims: string[], scope: string) => `${dims.join("¦")}§${scope}`;
const selfOf = (p: Probe) => ({ dims: (p.selfDims ?? []).map((i) => p.dims[i]), scope: p.selfScope ?? p.scope ?? "TRUE" });

function planAggs(): Agg[] {
  const m = new Map<string, Agg>();
  const need = (dims: string[], scope: string, metric: MetricId) => {
    const key = aggKey(dims, scope);
    const a = m.get(key) ?? { key, dims, scope, metrics: new Set<MetricId>() };
    a.metrics.add(metric);
    m.set(key, a);
  };
  for (const p of PROBES) {
    need(p.dims, p.scope ?? "TRUE", p.metric);
    const s = selfOf(p);
    need(s.dims, s.scope, p.metric);
  }
  return [...m.values()];
}

function aggSql(a: Agg, table: string): string {
  const dims = a.dims.map((d, i) => `CAST(${d} AS VARCHAR) AS d${i}`);
  const cols = [...a.metrics].map((id) => {
    const m = METRICS[id];
    return `count(*) FILTER (WHERE ${m.den} AND ${m.num}) AS ${id}_n, count(*) FILTER (WHERE ${m.den}) AS ${id}_d, count(DISTINCT pa_uid) FILTER (WHERE ${m.den}) AS ${id}_p`;
  });
  const inner = `SELECT batter_name, ${[...dims, ...cols].join(", ")} FROM ${table} WHERE ${a.scope} GROUP BY ALL`;
  return a.dims.length ? `SELECT * FROM (${inner}) WHERE ${a.dims.map((_, i) => `d${i} IS NOT NULL`).join(" AND ")}` : inner;
}

const pc = (c: Counted) => `${((c.num / c.den) * 100).toFixed(1)}%`;
const inverse = (c: Counted): Counted => ({ num: c.den - c.num, den: c.den });

/** Names the statistic when the headline states its opposite ("Takes 95%" from a 5% swing rate). */
export const rateLabel = (f: Pick<Finding, "headline" | "value" | "metric">): string => (` ${f.headline}`.includes(` ${pc(f.value)}`) || !f.value.num ? "" : `${METRICS[f.metric].name} `);

/** Says the finding in the direction a coach would: "takes" when swing rate is low, and so on. */
function headline(metric: MetricId, high: boolean, s: string, v: Counted): string {
  switch (metric) {
    case "swing": return high ? `Swings at ${pc(v)} of ${s}` : `Takes ${pc(inverse(v))} of ${s}`;
    case "freeze": case "heart_take": return high ? `Takes ${pc(v)} of ${s}` : `Swings at ${pc(inverse(v))} of ${s}`;
    case "chase": return high ? `Chases ${pc(v)} of ${s}` : v.num ? `Chases only ${pc(v)} of ${s}` : `Chased none of ${v.den} ${s}`;
    case "whiff": return high ? `Misses on ${pc(v)} of swings at ${s}` : v.num ? `Misses on only ${pc(v)} of swings at ${s}` : `Missed on none of ${v.den} swings at ${s}`;
    case "foul": return high ? `Fouls off ${pc(v)} of swings at ${s}` : `Fouls off only ${pc(v)} of swings at ${s}`;
    case "hard_hit": return high ? `Hits ${pc(v)} of ${s} at 95+ mph` : `Hits only ${pc(v)} of ${s} at 95+ mph`;
    case "weak_contact": return high ? `Weak contact on ${pc(v)} of ${s}` : `Weak contact on only ${pc(v)} of ${s}`;
    case "k": return high ? `Strikes out in ${pc(v)} of ${s}` : `Strikes out in only ${pc(v)} of ${s}`;
    case "k_looking": return high ? `Strikes out looking in ${pc(v)} of ${s}` : `Strikes out looking in only ${pc(v)} of ${s}`;
    case "k_or_weak": return high ? `${pc(v)} of ${s} end in a strikeout or weak contact` : `Only ${pc(v)} of ${s} end in a strikeout or weak contact`;
    default: return `${METRICS[metric].name} is ${pc(v)} on ${s}`;
  }
}

type AggRows = Map<string, Row[]>;
interface Candidate extends Omit<Finding, "q" | "evidence" | "score" | "group"> {
  family: string | null;
}

/** Pure comparison step: aggregates in, ranked findings out. */
export function compare(aggs: AggRows, minN: number, onlyProbes?: Set<string>): { findings: Finding[]; cells: number } {
  const cands: Candidate[] = [];
  const paOf = new Map<string, number>();
  for (const rows of aggs.values()) for (const r of rows) for (const k of Object.keys(r)) if (k.endsWith("_p")) paOf.set(String(r.batter_name), Math.max(paOf.get(String(r.batter_name)) ?? 0, Number(r[k])));

  for (const p of PROBES) {
    if (onlyProbes && !onlyProbes.has(p.id)) continue;
    const s = selfOf(p);
    const cell = aggs.get(aggKey(p.dims, p.scope ?? "TRUE"));
    const own = aggs.get(aggKey(s.dims, s.scope));
    if (!cell || !own) continue;
    const m = METRICS[p.metric];
    const n = (r: Row) => Number(r[`${p.metric}_n`]);
    const d = (r: Row) => Number(r[`${p.metric}_d`]);
    const dimsOf = (r: Row, k: number) => Array.from({ length: k }, (_, i) => String(r[`d${i}`]));
    const peers = new Map<string, { num: number; den: number; hitters: number }>();
    for (const r of cell) {
      if (!d(r)) continue;
      const k = dimsOf(r, p.dims.length).join("¦");
      const c = peers.get(k) ?? { num: 0, den: 0, hitters: 0 };
      peers.set(k, { num: c.num + n(r), den: c.den + d(r), hitters: c.hitters + 1 });
    }
    const ownBy = new Map(own.map((r) => [`${r.batter_name}¦${dimsOf(r, s.dims.length).join("¦")}`, r]));
    const minDen = Math.max(minN, p.minDen ?? 10);
    for (const r of cell) {
      const den = d(r);
      if (den < minDen) continue;
      const num = n(r);
      const hitter = String(r.batter_name);
      const dims = dimsOf(r, p.dims.length);
      const all = peers.get(dims.join("¦"))!;
      const peer = all.den - den >= 30 && all.hitters >= 3 ? { num: all.num - num, den: all.den - den, n: all.hitters - 1 } : null;
      const o = ownBy.get(`${hitter}¦${(p.selfDims ?? []).map((i) => dims[i]).join("¦")}`);
      // His own baseline is the complement: his OTHER comparable pitches, never the tested ones.
      const self = o && d(o) - den >= 15 ? { num: n(o) - num, den: d(o) - den } : null;
      const primary = p.primary === "peer" ? (peer ? "peer" : null) : self ? "self" : null;
      if (!primary) continue;
      const base = primary === "peer" ? peer! : self!;
      const rate = num / den;
      const delta = rate - base.num / base.den;
      // An effect every teammate shows too ("more strikeouts after an 0-1 start") is not specific to him.
      if (primary === "self" && p.topic !== "recent" && peer) {
        const vsPeer = rate - peer.num / peer.den;
        if (Math.sign(vsPeer) !== Math.sign(delta) || Math.abs(vsPeer) < 0.08) continue;
      }
      const recent = p.topic === "recent";
      const high = delta > 0;
      const ev = evaluate(p.metric, delta);
      const peerLabel = peer ? `${peer.n} teammates, same situation` : "";
      const selfLabel = recent ? "his earlier plate appearances" : "his other comparable pitches";
      cands.push({
        id: `${p.id}|${hitter}|${dims.join("|")}`, probeId: p.id, topic: p.topic, hitter, metric: p.metric,
        headline: recent ? `${m.name} ${high ? "up" : "down"} to ${pc({ num, den })} over his last 50 PA` : headline(p.metric, high, p.subject(dims), { num, den }),
        value: { num, den },
        comparison: { num: base.num, den: base.den, kind: primary === "peer" ? "teammates" : "self", label: primary === "peer" ? peerLabel : selfLabel },
        secondary: primary === "peer" ? (self ? { ...self, label: selfLabel } : null) : peer ? { num: peer.num, den: peer.den, label: peerLabel } : null,
        delta, interval: wilson(num, den)!, p: twoPropP(num, den, base.num, base.den),
        warning: null, tone: ev > 0 ? "strength" : ev < 0 ? "concern" : "habit",
        pas: Number(r[`${p.metric}_p`]), per100: (100 * den) / Math.max(1, paOf.get(hitter) ?? 1),
        review: p.review(dims), dims,
        cellSql: [p.scope ?? "TRUE", `(${m.den})`, ...p.dims.map((x, i) => `CAST(${x} AS VARCHAR) = ${sqlStr(dims[i])}`)].filter((x) => x !== "TRUE").join(" AND "),
        family: p.family ? `${hitter}|${p.family(dims)}|${(p.familyFlip ? -delta : delta) > 0 ? "+" : "-"}` : null,
      });
    }
  }

  const q = bhAdjust(cands.map((c) => c.p));
  const kept: (Finding & { family: string | null })[] = [];
  cands.forEach((c, i) => {
    const base = c.comparison.num / c.comparison.den;
    const effect = Math.abs(c.delta);
    const minEffect = ["k", "bb", "k_looking"].includes(c.metric) ? 0.07 : 0.12;
    if (effect < minEffect || c.p > 0.05 || (c.interval.lo <= base && base <= c.interval.hi)) return;
    const den = c.value.den;
    const evidence: Evidence = q[i] <= 0.05 && den >= 25 ? "Strong" : q[i] <= 0.2 && den >= 15 ? "Moderate" : "Exploratory";
    // Ranking: effect shrunk toward zero for small samples × how often the spot comes up × evidence.
    const shrunk = effect * (den / (den + 20));
    const freq = 0.6 + 0.4 * Math.min(1, c.per100 / 40);
    kept.push({
      ...c, q: q[i], evidence, group: c.tone === "strength" && c.topic !== "recent" ? "strengths" : c.topic,
      warning: den < 25 ? `Small sample: ${den} ${METRICS[c.metric].unit}.` : null,
      score: shrunk * freq * { Strong: 1, Moderate: 0.7, Exploratory: 0.35 }[evidence],
    });
  });
  kept.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const seenFamily = new Set<string>();
  const perGroup = new Map<string, number>();
  const findings = kept.filter((f) => {
    if (f.family) {
      if (seenFamily.has(f.family)) return false;
      seenFamily.add(f.family);
    }
    const k = `${f.hitter}|${f.topic}`;
    const c = perGroup.get(k) ?? 0;
    perGroup.set(k, c + 1);
    return c < 5;
  });
  return { findings: findings.map(({ family, ...f }) => (void family, f)), cells: cands.length };
}

let seq = 0;
export async function runScan(run: ScanRun, opts: ScanOptions): Promise<ScanResult> {
  const t0 = performance.now();
  const bg = { signal: opts.signal, background: true };
  const aggs = planAggs();
  const total = aggs.length + 1;
  const table = `scan_work_${++seq}`;
  const got: AggRows = new Map();
  const failed: string[] = [];
  let last: { findings: Finding[]; cells: number } = { findings: [], cells: 0 };
  opts.onProgress?.({ done: 0, total, label: "Preparing pitches", findings: [] });
  try {
    await run(
      `CREATE OR REPLACE TEMP TABLE ${table} AS SELECT ${COLS.join(", ")} FROM enriched_pitches WHERE ${opts.where}`, bg);
    for (const [i, a] of aggs.entries()) {
      try {
        got.set(a.key, await run(aggSql(a, table), bg));
      } catch (e) {
        if (opts.signal?.aborted || (e as Error).name === "AbortError") throw e;
        // One failed split must not lose the rest of the scan.
        console.warn("[scan]", a.key, e);
        failed.push(a.key);
      }
      if (i % 6 === 5) last = compare(got, opts.minN);
      opts.onProgress?.({ done: i + 2, total, label: "Checking tendencies", findings: last.findings });
    }
  } finally {
    await run(`DROP TABLE IF EXISTS ${table}`, { background: true }).catch(() => undefined);
  }
  last = compare(got, opts.minN);
  const hitters = new Set([...got.values()].flat().map((r) => r.batter_name)).size;
  return { ...last, checks: PROBES.length, hitters, failed, ms: performance.now() - t0, at: new Date().toISOString() };
}
