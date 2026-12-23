/** Team-page insights: at most three, each only when the evidence is there. Pure functions over roster rows. */
import { matesOf, type RosterRow } from "@/lib/profile";
import { displayName } from "@/lib/baseball";
import { previousPeriod, type FilterContext, type GlobalFilters } from "@/lib/periods";
import { mergeFilters, type PitchFilter } from "@/lib/stats/filters";
import { bhAdjust, twoPropP } from "@/lib/stats/math";
import { enough, evaluate, fmtDiff, fmtMetric, METRICS, readMetric, sumRows, type MetricId, type MetricValue } from "@/lib/stats/registry";

export interface Comparison {
  cur: PitchFilter;
  prev: PitchFilter;
  curLabel: string;
  prevLabel: string;
  /** False when the filter bar shows more than `cur`: change must not sit next to the headline numbers. */
  sameAsScreen: boolean;
}
const DATE_KEYS = ["dateFrom", "dateTo", "lastPA", "lastGames", "paRange", "gameRange"] as const;
const noDates = (f: PitchFilter) => {
  const o = { ...f };
  for (const k of DATE_KEYS) delete o[k];
  return o;
};
/** What "change" means for the current filters. All data compares its latest season with the one before. */
export function changeComparison(g: GlobalFilters, ctx: FilterContext, filter: PitchFilter, curLabel: string): Comparison | null {
  const base = noDates(filter);
  const p = previousPeriod(g.period, ctx.seasons);
  if (p) return { cur: filter, prev: mergeFilters(base, p.filter), curLabel, prevLabel: p.label, sameAsScreen: true };
  if (g.period.kind === "all" && ctx.seasons.length > 1) {
    const [a, b] = ctx.seasons.slice(-2);
    return { cur: mergeFilters(base, { dateFrom: b.from, dateTo: b.to }), prev: mergeFilters(base, { dateFrom: a.from, dateTo: a.to }), curLabel: b.label, prevLabel: a.label, sameAsScreen: false };
  }
  if (g.period.kind === "all") return { cur: mergeFilters(base, { lastGames: 10 }), prev: mergeFilters(base, { gameRange: [11, 20] }), curLabel: "last 10 games", prevLabel: "the 10 before", sameAsScreen: false };
  return null;
}

export interface Insight {
  kind: "improvement" | "concern" | "tendency";
  title: string;
  /** null = the whole team. */
  hitter: string | null;
  metric: MetricId;
  headline: string;
  value: MetricValue;
  ref: MetricValue;
  refLabel: string;
  diff: number;
  q: number;
  /** Which pitches back it: the current comparison period, or everything on screen. */
  scope: "current" | "screen";
}
const CHANGE: MetricId[] = ["chase", "whiff", "zone_contact", "heart_swing", "two_strike_contact", "hard_hit", "k", "bb"];
const STYLE: MetricId[] = ["swing", "first_pitch_swing", "heart_swing", "chase", "zone_swing"];
const Q_MAX = 0.1;
const MIN_GAP = 0.05;

/** More words for direction than up/down would need: the metric name already says what it is. */
const verb = (d: number) => (d > 0 ? "rose" : "fell");
function test(who: string | null, id: MetricId, a: MetricValue, b: MetricValue) {
  if (!enough(a) || !enough(b)) return null;
  return { who, id, a, b, d: a.value! - b.value!, p: twoPropP(a.num, a.den, b.num, b.den) };
}

export function teamInsights(screen: RosterRow[], cur: RosterRow[] | null, prev: RosterRow[] | null, cmp: Comparison | null, minPA: number): Insight[] {
  const out: Insight[] = [];
  if (cur && prev && cmp) {
    const tests = [];
    const ct = sumRows(cur, CHANGE), pt = sumRows(prev, CHANGE);
    for (const id of CHANGE) {
      tests.push(test(null, id, readMetric(ct, id), readMetric(pt, id)));
      for (const r of cur) {
        const o = prev.find((x) => x.batter_name === r.batter_name);
        if (o && Number(r.overall_pa) >= Math.min(minPA, 25) && Number(o.overall_pa) >= Math.min(minPA, 25)) tests.push(test(r.batter_name, id, readMetric(r, id), readMetric(o, id)));
      }
    }
    const ok = tests.filter((t) => t !== null);
    const qs = bhAdjust(ok.map((t) => t.p));
    const ranked = ok.map((t, i) => ({ ...t, q: qs[i] })).filter((t) => t.q <= Q_MAX && Math.abs(t.d) >= MIN_GAP).sort((x, y) => x.p - y.p);
    for (const [kind, sign, title] of [["improvement", 1, "Biggest improvement"], ["concern", -1, "Emerging concern"]] as const) {
      const t = ranked.find((x) => evaluate(x.id, x.d) === sign);
      if (t) out.push({ kind, title, hitter: t.who, metric: t.id, value: t.a, ref: t.b, refLabel: cmp.prevLabel, diff: t.d, q: t.q, scope: "current", headline: `${t.who ? `${displayName(t.who)}’s` : "The team’s"} ${METRICS[t.id].name.toLowerCase()} ${verb(t.d)} to ${fmtMetric(t.a)} in ${cmp.curLabel}, from ${fmtMetric(t.b)} in ${cmp.prevLabel}.` });
    }
  }
  const styles = [];
  for (const r of screen) {
    if (Number(r.overall_pa) < minPA) continue;
    const mates = matesOf(screen, r.batter_name, STYLE);
    for (const id of STYLE) styles.push(test(r.batter_name, id, readMetric(r, id), readMetric(mates, id)));
  }
  const ok = styles.filter((t) => t !== null);
  const qs = bhAdjust(ok.map((t) => t.p));
  const t = ok.map((x, i) => ({ ...x, q: qs[i] })).filter((x) => x.q <= 0.05 && Math.abs(x.d) >= 0.08).sort((x, y) => x.p - y.p)[0];
  if (t) out.push({ kind: "tendency", title: "Most distinctive approach", hitter: t.who, metric: t.id, value: t.a, ref: t.b, refLabel: "teammates", diff: t.d, q: t.q, scope: "screen", headline: `${displayName(t.who!)}’s ${METRICS[t.id].name.toLowerCase()} is ${fmtMetric(t.a)}, ${fmtDiff(t.id, t.d)} against teammates (${fmtMetric(t.b)}).` });
  return out;
}
