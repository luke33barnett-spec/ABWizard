/** Hitter DNA: percentiles within the imported dataset, and rule-based descriptors with visible criteria. */
import type { Row } from "@/lib/ingest";
import type { RosterRow } from "@/lib/profile";
import { percentileRank } from "@/lib/stats/math";
import { enough, fmtValue, METRICS, metricCols, readMetric, sumRows, type MetricId, type MetricValue } from "@/lib/stats/registry";

/** Fewer eligible hitters than this and a percentile says more about the group than the player. */
export const MIN_GROUP = 8;

export const DNA_BARS: { metric: MetricId; label: string }[] = [
  { metric: "chase", label: "Chase avoidance" },
  { metric: "zone_contact", label: "Zone contact" },
  { metric: "contact", label: "Overall contact" },
  { metric: "two_strike_contact", label: "Two-strike contact" },
  { metric: "heart_swing", label: "Heart-zone aggression" },
  { metric: "hard_hit", label: "Hard-hit rate" },
  { metric: "avg_ev", label: "Exit velocity" },
  { metric: "bb", label: "Walk rate" },
  { metric: "k", label: "Strikeout avoidance" },
];

export interface Percentile {
  metric: MetricId;
  value: MetricValue;
  /** 100 = best among eligible hitters (or highest, for descriptive metrics). null when suppressed. */
  pct: number | null;
  /** Eligible hitters, this one included. */
  group: number;
  reason: string | null;
}

/** Hitters with the minimum plate appearances and enough chances on this metric. */
export function eligible<T extends Row & { overall_pa: number }>(rows: T[], metric: MetricId, minPA: number): T[] {
  return rows.filter((r) => Number(r.overall_pa) >= minPA && enough(readMetric(r, metric)));
}

export function percentile(rows: RosterRow[], hitter: string, metric: MetricId, minPA: number): Percentile {
  const me = rows.find((r) => r.batter_name === hitter);
  const value = readMetric(me, metric);
  const pool = eligible(rows, metric, minPA);
  const base = { metric, value, group: pool.length };
  if (!me || value.value === null) return { ...base, pct: null, reason: `No ${METRICS[metric].unit}` };
  if (Number(me.overall_pa) < minPA) return { ...base, pct: null, reason: `Under ${minPA} PA` };
  if (!enough(value)) return { ...base, pct: null, reason: `Needs ${METRICS[metric].minSample} ${METRICS[metric].unit}` };
  if (pool.length < MIN_GROUP) return { ...base, pct: null, reason: `Only ${pool.length} eligible hitters` };
  return { ...base, reason: null, pct: percentileRank(pool.map((r) => readMetric(r, metric).value!), value.value, METRICS[metric].direction !== "lower") };
}

// ---------------------------------------------------------------------------
// Descriptors
// ---------------------------------------------------------------------------
type Source = "all" | "breaking" | "ahead";
interface Rule {
  metric: MetricId;
  source?: Source;
  /** Position among eligible hitters by raw value: "high" 75 = at or above the 75th percentile. */
  side: "high" | "low";
  cut: number;
}
interface TraitDef {
  id: string;
  label: string;
  tone: "strength" | "concern" | "style";
  rules: Rule[];
}
const TRAITS: TraitDef[] = [
  { id: "selective-power", label: "Selective power hitter", tone: "strength", rules: [{ metric: "chase", side: "low", cut: 40 }, { metric: "hard_hit", side: "high", cut: 60 }] },
  { id: "early", label: "Aggressive early-count hitter", tone: "style", rules: [{ metric: "first_pitch_swing", side: "high", cut: 75 }] },
  { id: "patient", label: "Patient, draws walks", tone: "strength", rules: [{ metric: "swing", side: "low", cut: 40 }, { metric: "bb", side: "high", cut: 60 }] },
  { id: "contact", label: "High-contact profile", tone: "strength", rules: [{ metric: "contact", side: "high", cut: 75 }] },
  { id: "two-strike", label: "Strong two-strike contact", tone: "strength", rules: [{ metric: "two_strike_contact", side: "high", cut: 75 }] },
  { id: "impact", label: "High-impact contact", tone: "strength", rules: [{ metric: "hard_hit", side: "high", cut: 70 }, { metric: "avg_ev", side: "high", cut: 70 }] },
  { id: "chase", label: "Elevated chase tendency", tone: "concern", rules: [{ metric: "chase", side: "high", cut: 75 }] },
  { id: "miss", label: "Elevated swing-and-miss", tone: "concern", rules: [{ metric: "whiff", side: "high", cut: 75 }] },
  { id: "passive-ahead", label: "Passive in damage counts", tone: "concern", rules: [{ metric: "zone_swing", source: "ahead", side: "low", cut: 25 }] },
  { id: "breaking", label: "Breaking-ball vulnerability", tone: "concern", rules: [{ metric: "whiff", source: "breaking", side: "high", cut: 70 }, { metric: "chase", source: "breaking", side: "high", cut: 55 }] },
];
const SOURCE_LABEL: Record<Source, string> = { all: "", breaking: " on breaking balls", ahead: " when ahead in the count" };
const TRAIT_METRICS: MetricId[] = ["whiff", "chase", "zone_swing"];

/** Extra split the breaking-ball and damage-count descriptors need. */
export function traitSql(where: string): string {
  return `SELECT batter_name, coalesce(pitch_group = 'Breaking', FALSE) AS brk, coalesce(count_bucket = 'Hitter Ahead', FALSE) AS ahead, ${metricCols(TRAIT_METRICS)} FROM enriched_pitches WHERE ${where} GROUP BY ALL`;
}

export interface Trait {
  id: string;
  label: string;
  tone: TraitDef["tone"];
  /** Rule and the hitter's own number, one per criterion. */
  criteria: string[];
}

export function describeHitter(roster: RosterRow[], traitRows: Row[], hitter: string, minPA: number): Trait[] {
  const by = (keep: (r: Row) => boolean): (Row & { overall_pa: number; batter_name: string })[] =>
    roster.map((p) => ({ ...sumRows(traitRows.filter((r) => r.batter_name === p.batter_name && keep(r)), TRAIT_METRICS), overall_pa: p.overall_pa, batter_name: p.batter_name }));
  const src: Record<Source, (Row & { overall_pa: number; batter_name: string })[]> = { all: roster, breaking: by((r) => Boolean(r.brk)), ahead: by((r) => Boolean(r.ahead)) };
  const out: Trait[] = [];
  for (const t of TRAITS) {
    const criteria: string[] = [];
    const ok = t.rules.every((r) => {
      const rows = src[r.source ?? "all"];
      const pool = eligible(rows, r.metric, minPA);
      const me = pool.find((x) => x.batter_name === hitter);
      if (!me || pool.length < MIN_GROUP) return false;
      const v = readMetric(me, r.metric);
      const rank = percentileRank(pool.map((x) => readMetric(x, r.metric).value!), v.value!, true)!;
      if (r.side === "high" ? rank < r.cut : rank > r.cut) return false;
      criteria.push(`${METRICS[r.metric].name}${SOURCE_LABEL[r.source ?? "all"]} in the ${r.side === "high" ? `highest ${100 - r.cut}%` : `lowest ${r.cut}%`} of ${pool.length} eligible hitters: ${fmtValue(r.metric, v.value)} (${v.num}/${v.den})`);
      return true;
    });
    if (ok) out.push({ id: t.id, label: t.label, tone: t.tone, criteria });
  }
  return out;
}
/** Every rule in words, for the methodology page. */
export const TRAIT_RULES = TRAITS.map((t) => ({ label: t.label, rule: t.rules.map((r) => `${METRICS[r.metric].name}${SOURCE_LABEL[r.source ?? "all"]} in the ${r.side === "high" ? `highest ${100 - r.cut}%` : `lowest ${r.cut}%`}`).join(" and ") }));

// ---------------------------------------------------------------------------
// Similar approach
// ---------------------------------------------------------------------------
export const SIMILAR_METRICS: MetricId[] = ["swing", "heart_swing", "chase", "first_pitch_swing", "whiff", "two_strike_contact", "hard_hit", "bb", "k"];
export interface Similar {
  hitter: string;
  /** Root-mean-square gap in standard deviations across the metrics. 0 = identical. */
  distance: number;
  alike: MetricId[];
  different: MetricId[];
}
export function similarHitters(roster: RosterRow[], hitter: string, minPA: number): { group: number; list: Similar[]; reason: string | null } {
  const pool = roster.filter((r) => Number(r.overall_pa) >= minPA && SIMILAR_METRICS.every((m) => readMetric(r, m).value !== null && readMetric(r, m).den >= METRICS[m].minSample / 2));
  const me = pool.find((r) => r.batter_name === hitter);
  if (!me) return { group: pool.length, list: [], reason: `Needs ${minPA} PA and enough chances on every metric.` };
  if (pool.length < 5) return { group: pool.length, list: [], reason: "Fewer than five hitters qualify." };
  const sd = new Map(SIMILAR_METRICS.map((m) => {
    const v = pool.map((r) => readMetric(r, m).value!);
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    return [m, Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length)] as const;
  }));
  const list = pool
    .filter((r) => r !== me)
    .map((r) => {
      const gaps = SIMILAR_METRICS.map((m) => ({ m, z: sd.get(m) ? Math.abs(readMetric(r, m).value! - readMetric(me, m).value!) / sd.get(m)! : 0 })).sort((a, b) => a.z - b.z);
      return { hitter: r.batter_name, distance: Math.sqrt(gaps.reduce((s, g) => s + g.z ** 2, 0) / gaps.length), alike: gaps.slice(0, 3).map((g) => g.m), different: gaps.slice(-2).reverse().map((g) => g.m) };
    })
    .sort((a, b) => a.distance - b.distance);
  return { group: pool.length, list, reason: null };
}
