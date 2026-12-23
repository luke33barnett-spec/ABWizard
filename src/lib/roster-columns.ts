/** Roster table columns: registry metrics, a few basics, and situational versions of registry metrics. */
import type { Row } from "@/lib/ingest";
import type { RosterRow } from "@/lib/profile";
import { isMetricId, METRIC_IDS, METRICS, metricCols, readMetric, sumRows, type MetricId, type MetricValue } from "@/lib/stats/registry";

export const SITUATIONS: Record<string, { label: string; long: string; test: (r: Row) => boolean }> = {
  R: { label: "vs RHP", long: "against right-handed pitchers", test: (r) => r.hand === "R" },
  L: { label: "vs LHP", long: "against left-handed pitchers", test: (r) => r.hand === "L" },
  risp: { label: "RISP", long: "with runners in scoring position", test: (r) => r.risp === true },
  ahead: { label: "Ahead", long: "when ahead in the count", test: (r) => r.bucket === "Hitter Ahead" },
  behind: { label: "Behind", long: "when behind in the count", test: (r) => r.bucket === "Pitcher Ahead" },
};
const SIT_METRICS: MetricId[] = ["ops", "whiff", "chase", "zone_swing", "swing", "k", "hard_hit"];
export const situationalSql = (where: string) => `SELECT batter_name, pitcher_throws AS hand, risp, count_bucket AS bucket, ${metricCols(SIT_METRICS)} FROM enriched_pitches WHERE ${where} GROUP BY ALL`;

export interface ColumnDef { key: string; label: string; title: string; metric: MetricId; situation?: string }
export function column(key: string): ColumnDef | null {
  if (isMetricId(key)) return { key, label: METRICS[key].abbr, title: METRICS[key].name, metric: key };
  const [, s, m] = key.match(/^@(\w+):(\w+)$/) ?? [];
  if (s && SITUATIONS[s] && isMetricId(m)) return { key, label: `${METRICS[m].abbr} ${SITUATIONS[s].label}`, title: `${METRICS[m].name} ${SITUATIONS[s].long}`, metric: m, situation: s };
  return null;
}
export const PRESETS: { id: string; label: string; cols: string[] }[] = [
  { id: "overview", label: "Overview", cols: ["pa", "avg", "obp", "slg", "ops", "k", "bb", "chase", "whiff", "heart_swing", "hard_hit"] },
  { id: "discipline", label: "Plate discipline", cols: ["pa", "swing", "first_pitch_swing", "zone_swing", "freeze", "heart_swing", "chase", "decision_diff", "called_strike", "bb"] },
  { id: "contact", label: "Contact", cols: ["pa", "contact", "zone_contact", "chase_contact", "whiff", "csw", "foul", "in_play", "avg_contact", "k"] },
  { id: "power", label: "Power", cols: ["pa", "bip", "avg_ev", "max_ev", "hard_hit", "sweet_spot", "weak_contact", "avg_la", "iso", "slg"] },
  { id: "two-strike", label: "Two-strike approach", cols: ["pa", "two_strike_contact", "two_strike_whiff", "two_strike_chase", "two_strike_freeze", "k", "k_looking", "k_or_weak"] },
  { id: "situational", label: "Situational", cols: ["pa", "@R:ops", "@L:ops", "@R:whiff", "@L:whiff", "@risp:ops", "@risp:k", "@ahead:zone_swing", "@behind:chase"] },
  { id: "advanced", label: "Advanced", cols: ["pitches", "pa", "ops", "iso", "decision_diff", "csw", "zone_seen", "k_or_weak", "sweet_spot", "avg_ev", "chase_contact"] },
];
export const ALL_COLUMNS: { group: string; keys: string[] }[] = [
  ...(["Volume", "Swing decisions", "Contact", "Two-strike", "Batted ball", "Outcomes"] as const).map((g) => ({ group: g as string, keys: METRIC_IDS.filter((m) => METRICS[m].group === g) as string[] })),
  { group: "Situational", keys: Object.keys(SITUATIONS).flatMap((s) => SIT_METRICS.map((m) => `@${s}:${m}`)) },
];
export function situationalIndex(rows: Row[] | null): (hitter: string | null, c: ColumnDef) => MetricValue | null {
  return (hitter, c) => (rows ? readMetric(sumRows(rows.filter((r) => (hitter === null || r.batter_name === hitter) && SITUATIONS[c.situation!].test(r)), [c.metric]), c.metric) : null);
}

const cell = (v: string | number | null) => {
  let s = v === null ? "" : String(v);
  if (/^[=+\-@\t]/.test(s) && !/^-?\d/.test(s)) s = `'${s}`; // never let a spreadsheet run a name as a formula
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** Visible columns with numerators and denominators, and the filters they were computed under. */
export function rosterCsv(rows: RosterRow[], cols: ColumnDef[], value: (r: RosterRow, c: ColumnDef) => MetricValue | null, filters: string): string {
  const head = ["Hitter", "Bats", "PA (before pitch filters)", "Games", ...cols.flatMap((c) => (METRICS[c.metric].kind === "count" ? [c.label] : [c.label, `${c.label} numerator`, `${c.label} denominator`])), "Filters"];
  const body = rows.map((r) => [
    r.batter_name, r.side, r.overall_pa, r.games,
    ...cols.flatMap((c) => {
      const v = value(r, c);
      if (METRICS[c.metric].kind === "count") return [v?.value ?? null];
      const pct = METRICS[c.metric].format === "pct" || METRICS[c.metric].format === "pp";
      return [v?.value === null || !v ? null : Number((pct ? v.value * 100 : v.value).toFixed(pct ? 1 : 3)), v?.num ?? null, v?.den ?? null];
    }),
    filters,
  ]);
  return [head, ...body].map((l) => l.map(cell).join(",")).join("\n");
}
