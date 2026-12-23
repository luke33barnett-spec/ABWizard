/**
 * THE metric registry. Every rate, average and count shown anywhere in ABWizard
 * (dashboards, profiles, Compare, Auto-Scout, Ask, reports, CSV exports, the
 * glossary) is defined here once, as a numerator and a denominator over
 * `enriched_pitches`. Nothing else in the app may define its own version.
 *
 * Rules that keep numbers honest:
 *  - Group rates are always sum(numerators) / sum(denominators). Player
 *    percentages are never averaged.
 *  - `num`/`den` are SQL booleans from this file only; user input never reaches them.
 *  - `minSample` is this app's display threshold, not a published benchmark.
 */

export type MetricFormat = "pct" | "avg" | "mph" | "deg" | "pp" | "int";
export type Direction = "higher" | "lower" | "neutral";
export type MetricGroup = "Volume" | "Swing decisions" | "Contact" | "Two-strike" | "Batted ball" | "Outcomes";

export interface MetricDef {
  id: MetricId;
  name: string;
  abbr: string;
  group: MetricGroup;
  definition: string;
  numerator: string;
  denominator: string;
  eligibility: string;
  missing: string;
  format: MetricFormat;
  /** Which way is better for the HITTER. "neutral" = descriptive; never colored good/bad. */
  direction: Direction;
  minSample: number;
  unit: string;
  /** Results are attached to the last pitch of the PA, so pitch filters mean "PAs that ended on such a pitch". */
  level: "pitch" | "pa";
  kind: "rate" | "ratio" | "mean" | "max" | "count" | "composite";
  /** rate: boolean counted in the numerator. ratio/mean/max: numeric expression. */
  num?: string;
  den?: string;
  parts?: readonly BaseMetricId[];
}

const LOC_MISSING = "Pitches without a tracked location are excluded.";
const NONE_MISSING = "Pitches with an unknown call are excluded.";
const PA_MISSING = "Incomplete plate appearances (no recorded result) are excluded.";
const EV_MISSING = "Balls in play without a tracked exit velocity are excluded, never treated as 0.";
const DEC = "Pitches the hitter could offer at: excludes intentional balls, pitchouts, clock violations and unknown calls.";
const TERM = "is_pa_terminal_pitch AND pa_is_complete";

type Def = Omit<MetricDef, "id" | "parts">;
function rate(d: Omit<Def, "kind" | "format" | "level" | "missing" | "eligibility"> & Partial<Def>): Def {
  return { kind: "rate", format: "pct", level: "pitch", missing: LOC_MISSING, eligibility: DEC, ...d };
}

const DEFS = {
  pitches: { name: "Pitches", abbr: "P", group: "Volume", definition: "Pitches seen.", numerator: "Pitches", denominator: "—", eligibility: "Every imported pitch after exact duplicates are removed.", missing: "None excluded.", format: "int", direction: "neutral", minSample: 0, unit: "pitches", level: "pitch", kind: "count", den: "TRUE" },
  pa: { name: "Plate Appearances", abbr: "PA", group: "Volume", definition: "Completed plate appearances in the imported tracking data. This can include scrimmages, so it is not an official total.", numerator: "Completed PA", denominator: "—", eligibility: "PAs with a recorded or derivable result.", missing: PA_MISSING, format: "int", direction: "neutral", minSample: 0, unit: "PA", level: "pa", kind: "count", den: TERM },
  bip: { name: "Balls in Play", abbr: "BIP", group: "Volume", definition: "Balls put in play, including home runs and bunts.", numerator: "Balls in play", denominator: "—", eligibility: "Pitch call is In Play.", missing: "None excluded.", format: "int", direction: "neutral", minSample: 0, unit: "balls in play", level: "pitch", kind: "count", den: "is_in_play" },

  swing: rate({ name: "Swing Rate", abbr: "Swing%", group: "Swing decisions", definition: "How often he swings at a pitch.", numerator: "Swings (misses, fouls, balls in play)", denominator: "Pitches", missing: NONE_MISSING, direction: "neutral", minSample: 50, unit: "pitches", num: "is_swing", den: "is_decision" }),
  take: rate({ name: "Take Rate", abbr: "Take%", group: "Swing decisions", definition: "How often he does not swing.", numerator: "Takes", denominator: "Pitches", missing: NONE_MISSING, direction: "neutral", minSample: 50, unit: "pitches", num: "is_take", den: "is_decision" }),
  zone_swing: rate({ name: "Zone Swing Rate", abbr: "Z-Swing%", group: "Swing decisions", definition: "How often he swings at pitches inside the strike zone.", numerator: "Swings at in-zone pitches", denominator: "In-zone pitches", direction: "neutral", minSample: 40, unit: "in-zone pitches", num: "is_swing", den: "is_decision AND in_zone" }),
  freeze: rate({ name: "Freeze Rate", abbr: "Freeze%", group: "Swing decisions", definition: "How often he takes a pitch inside the strike zone. It is exactly 100% minus Zone Swing Rate. A take early in the count can be a good decision; read it with the count.", numerator: "Takes on in-zone pitches", denominator: "In-zone pitches", direction: "neutral", minSample: 40, unit: "in-zone pitches", num: "is_take", den: "is_decision AND in_zone" }),
  heart_swing: rate({ name: "Heart-Zone Swing Rate", abbr: "Heart Swing%", group: "Swing decisions", definition: "How often he swings at pitches in the heart of the plate (the middle two-thirds of the zone in each direction).", numerator: "Swings at Heart pitches", denominator: "Heart pitches", direction: "higher", minSample: 25, unit: "Heart pitches", num: "is_swing", den: "is_decision AND attack_zone = 'Heart'" }),
  heart_take: rate({ name: "Heart-Zone Take Rate", abbr: "Heart Take%", group: "Swing decisions", definition: "How often he takes pitches in the heart of the plate. Exactly 100% minus Heart-Zone Swing Rate.", numerator: "Takes on Heart pitches", denominator: "Heart pitches", direction: "lower", minSample: 25, unit: "Heart pitches", num: "is_take", den: "is_decision AND attack_zone = 'Heart'" }),
  chase: rate({ name: "Chase Rate", abbr: "Chase%", group: "Swing decisions", definition: "How often he swings at pitches outside the strike zone.", numerator: "Swings at out-of-zone pitches", denominator: "Out-of-zone pitches", direction: "lower", minSample: 40, unit: "out-of-zone pitches", num: "is_swing", den: "is_decision AND in_zone = FALSE" }),
  first_pitch_swing: rate({ name: "First-Pitch Swing Rate", abbr: "1st-Pitch Swing%", group: "Swing decisions", definition: "How often he swings at the 0-0 pitch.", numerator: "Swings at 0-0", denominator: "Pitches thrown at 0-0", eligibility: "Pitches whose recorded count is 0-0. A PA whose tracking starts mid-count has no 0-0 pitch and is not counted.", missing: "PAs missing their first pitch are excluded.", direction: "neutral", minSample: 30, unit: "first pitches", num: "is_swing", den: "is_decision AND count_str = '0-0'" }),
  first_pitch_strike_swing: rate({ name: "First-Pitch Strike Swing Rate", abbr: "1st-Pitch Z-Swing%", group: "Swing decisions", definition: "How often he swings at 0-0 pitches that are in the strike zone.", numerator: "Swings at in-zone 0-0 pitches", denominator: "In-zone 0-0 pitches", direction: "neutral", minSample: 20, unit: "in-zone first pitches", num: "is_swing", den: "is_decision AND in_zone AND count_str = '0-0'" }),
  zone_seen: rate({ name: "Zone Rate Seen", abbr: "Zone%", group: "Swing decisions", definition: "Share of pitches he sees that are in the strike zone. Describes how he is pitched.", numerator: "In-zone pitches", denominator: "Pitches with a tracked location", direction: "neutral", minSample: 50, unit: "pitches", num: "in_zone", den: "is_decision AND has_loc" }),
  called_strike: rate({ name: "Called Strikes per Take", abbr: "CStr%", group: "Swing decisions", definition: "When he takes, how often it is called a strike.", numerator: "Called strikes", denominator: "Takes", missing: NONE_MISSING, direction: "lower", minSample: 40, unit: "takes", num: "is_called_strike", den: "is_take" }),
  csw: rate({ name: "Called Strikes + Whiffs", abbr: "CSW%", group: "Swing decisions", definition: "Share of pitches that end as a called strike or a swing and miss.", numerator: "Called strikes + whiffs", denominator: "Pitches", missing: NONE_MISSING, direction: "lower", minSample: 50, unit: "pitches", num: "(is_called_strike OR is_whiff)", den: "is_decision" }),

  whiff: rate({ name: "Whiff Rate", abbr: "Whiff%", group: "Contact", definition: "How often he misses when he swings. Caught foul tips count as misses.", numerator: "Swings and misses", denominator: "Swings", eligibility: "Every swing, including bunt attempts.", missing: NONE_MISSING, direction: "lower", minSample: 30, unit: "swings", num: "is_whiff", den: "is_swing" }),
  contact: rate({ name: "Contact Rate", abbr: "Contact%", group: "Contact", definition: "How often he makes contact (foul or in play) when he swings. Exactly 100% minus Whiff Rate.", numerator: "Fouls + balls in play", denominator: "Swings", eligibility: "Every swing.", missing: NONE_MISSING, direction: "higher", minSample: 30, unit: "swings", num: "is_contact", den: "is_swing" }),
  zone_contact: rate({ name: "Zone Contact Rate", abbr: "Z-Contact%", group: "Contact", definition: "How often he makes contact when he swings at a strike.", numerator: "Contact on in-zone swings", denominator: "Swings at in-zone pitches", eligibility: "Swings at pitches with a tracked location.", direction: "higher", minSample: 30, unit: "in-zone swings", num: "is_contact", den: "is_swing AND in_zone" }),
  chase_contact: rate({ name: "Chase Contact Rate", abbr: "O-Contact%", group: "Contact", definition: "How often he makes contact when he chases.", numerator: "Contact on out-of-zone swings", denominator: "Swings at out-of-zone pitches", eligibility: "Swings at pitches with a tracked location.", direction: "neutral", minSample: 25, unit: "chases", num: "is_contact", den: "is_swing AND in_zone = FALSE" }),
  foul: rate({ name: "Foul Rate", abbr: "Foul%", group: "Contact", definition: "Share of swings that are fouled off.", numerator: "Foul balls", denominator: "Swings", eligibility: "Every swing.", missing: NONE_MISSING, direction: "neutral", minSample: 30, unit: "swings", num: "is_foul", den: "is_swing" }),
  in_play: rate({ name: "In-Play Rate", abbr: "InPlay%", group: "Contact", definition: "Share of swings that put the ball in play.", numerator: "Balls in play", denominator: "Swings", eligibility: "Every swing.", missing: NONE_MISSING, direction: "neutral", minSample: 30, unit: "swings", num: "is_in_play", den: "is_swing" }),

  two_strike_contact: rate({ name: "Two-Strike Contact Rate", abbr: "2K Contact%", group: "Two-strike", definition: "Contact rate on swings with two strikes.", numerator: "Contact on two-strike swings", denominator: "Swings with two strikes", eligibility: "Swings with two strikes before the pitch.", missing: "Pitches with an unknown count are excluded.", direction: "higher", minSample: 25, unit: "two-strike swings", num: "is_contact", den: "is_swing AND two_strikes" }),
  two_strike_whiff: rate({ name: "Two-Strike Whiff Rate", abbr: "2K Whiff%", group: "Two-strike", definition: "Whiff rate on swings with two strikes.", numerator: "Misses on two-strike swings", denominator: "Swings with two strikes", eligibility: "Swings with two strikes before the pitch.", missing: "Pitches with an unknown count are excluded.", direction: "lower", minSample: 25, unit: "two-strike swings", num: "is_whiff", den: "is_swing AND two_strikes" }),
  two_strike_chase: rate({ name: "Two-Strike Chase Rate", abbr: "2K Chase%", group: "Two-strike", definition: "Chase rate with two strikes. Hitters expand to protect, so compare it with other two-strike rates only.", numerator: "Two-strike swings out of the zone", denominator: "Two-strike pitches out of the zone", direction: "lower", minSample: 25, unit: "two-strike out-of-zone pitches", num: "is_swing", den: "is_decision AND in_zone = FALSE AND two_strikes" }),
  two_strike_freeze: rate({ name: "Two-Strike Freeze Rate", abbr: "2K Freeze%", group: "Two-strike", definition: "How often he takes an in-zone pitch with two strikes, where a called strike ends the at-bat.", numerator: "Two-strike takes in the zone", denominator: "Two-strike in-zone pitches", direction: "lower", minSample: 20, unit: "two-strike in-zone pitches", num: "is_take", den: "is_decision AND in_zone AND two_strikes" }),

  hard_hit: rate({ name: "Hard-Hit Rate", abbr: "HardHit%", group: "Batted ball", definition: "Share of tracked balls in play hit 95 mph or harder.", numerator: "Balls in play at 95+ mph", denominator: "Balls in play with a tracked exit velocity", eligibility: "Balls in play, excluding bunts.", missing: EV_MISSING, direction: "higher", minSample: 20, unit: "tracked balls in play", num: "exit_speed >= 95", den: "has_ev" }),
  weak_contact: rate({ name: "Weak-Contact Rate", abbr: "Weak%", group: "Batted ball", definition: "Share of tracked balls in play hit under 80 mph or popped up (launch angle over 50°).", numerator: "Under 80 mph, or over 50° launch", denominator: "Balls in play with a tracked exit velocity", eligibility: "Balls in play, excluding bunts.", missing: EV_MISSING, direction: "lower", minSample: 20, unit: "tracked balls in play", num: "(exit_speed < 80 OR coalesce(launch_angle > 50, FALSE))", den: "has_ev" }),
  sweet_spot: rate({ name: "Sweet-Spot Rate", abbr: "SwSp%", group: "Batted ball", definition: "Share of balls in play launched between 8° and 32°.", numerator: "Launch angle 8–32°", denominator: "Balls in play with a tracked launch angle", eligibility: "Balls in play, excluding bunts.", missing: "Balls in play without a tracked launch angle are excluded.", direction: "higher", minSample: 20, unit: "tracked balls in play", num: "launch_angle BETWEEN 8 AND 32", den: "is_in_play AND NOT is_bunt AND launch_angle IS NOT NULL" }),
  avg_ev: { name: "Average Exit Velocity", abbr: "Avg EV", group: "Batted ball", definition: "Mean exit velocity on tracked balls in play.", numerator: "Sum of exit velocities", denominator: "Balls in play with a tracked exit velocity", eligibility: "Balls in play, excluding bunts.", missing: EV_MISSING, format: "mph", direction: "higher", minSample: 20, unit: "tracked balls in play", level: "pitch", kind: "mean", num: "exit_speed", den: "has_ev" },
  max_ev: { name: "Maximum Exit Velocity", abbr: "Max EV", group: "Batted ball", definition: "Hardest tracked ball in play.", numerator: "Highest exit velocity", denominator: "Balls in play with a tracked exit velocity", eligibility: "Balls in play, excluding bunts.", missing: EV_MISSING, format: "mph", direction: "higher", minSample: 10, unit: "tracked balls in play", level: "pitch", kind: "max", num: "exit_speed", den: "has_ev" },
  avg_la: { name: "Average Launch Angle", abbr: "Avg LA", group: "Batted ball", definition: "Mean launch angle on balls in play.", numerator: "Sum of launch angles", denominator: "Balls in play with a tracked launch angle", eligibility: "Balls in play, excluding bunts.", missing: "Balls in play without a tracked launch angle are excluded.", format: "deg", direction: "neutral", minSample: 20, unit: "tracked balls in play", level: "pitch", kind: "mean", num: "launch_angle", den: "is_in_play AND NOT is_bunt AND launch_angle IS NOT NULL" },

  k: rate({ name: "Strikeout Rate", abbr: "K%", group: "Outcomes", definition: "Share of plate appearances that end in a strikeout.", numerator: "Strikeouts", denominator: "Completed PA", eligibility: "Completed plate appearances.", missing: PA_MISSING, direction: "lower", minSample: 50, unit: "PA", level: "pa", num: "pa_is_k", den: TERM }),
  k_looking: rate({ name: "Looking Strikeout Rate", abbr: "K-Looking%", group: "Outcomes", definition: "Share of plate appearances that end on a called strike three.", numerator: "Strikeouts on a called strike", denominator: "Completed PA", eligibility: "Completed plate appearances.", missing: PA_MISSING, direction: "lower", minSample: 50, unit: "PA", level: "pa", num: "pa_is_k_looking", den: TERM }),
  bb: rate({ name: "Walk Rate", abbr: "BB%", group: "Outcomes", definition: "Share of plate appearances that end in a walk, intentional walks included.", numerator: "Walks", denominator: "Completed PA", eligibility: "Completed plate appearances.", missing: PA_MISSING, direction: "higher", minSample: 50, unit: "PA", level: "pa", num: "pa_is_bb", den: TERM }),
  k_or_weak: rate({ name: "Strikeout or Weak Contact", abbr: "K/Weak%", group: "Outcomes", definition: "Share of plate appearances that end in a strikeout or weakly hit ball in play.", numerator: "Strikeouts + weak contact", denominator: "Completed PA", eligibility: "Completed plate appearances.", missing: PA_MISSING + " Balls in play without exit velocity count as not weak.", direction: "lower", minSample: 50, unit: "PA", level: "pa", num: "(pa_is_k OR (has_ev AND (exit_speed < 80 OR coalesce(launch_angle > 50, FALSE))))", den: TERM }),
  avg: rate({ name: "Batting Average", abbr: "AVG", group: "Outcomes", definition: "Hits per at-bat.", numerator: "Hits", denominator: "At-bats", eligibility: "PAs that are at-bats: not walks, hit-by-pitches, sacrifices or catcher's interference.", missing: PA_MISSING + " Balls in play with no recorded result are excluded.", format: "avg", direction: "higher", minSample: 50, unit: "AB", level: "pa", num: "pa_is_hit", den: "is_pa_terminal_pitch AND pa_is_ab" }),
  avg_contact: rate({ name: "Batting Average on Contact", abbr: "AVG Contact", group: "Outcomes", definition: "Hits per at-bat that ended with a ball in play, home runs included.", numerator: "Hits", denominator: "At-bats ending with a ball in play", eligibility: "Balls in play with a recorded at-bat result.", missing: PA_MISSING, format: "avg", direction: "higher", minSample: 20, unit: "balls in play", num: "pa_is_hit", den: "is_in_play AND is_pa_terminal_pitch AND pa_is_ab" }),
  obp: rate({ name: "On-Base Percentage", abbr: "OBP", group: "Outcomes", definition: "How often he reaches base by hit, walk or hit-by-pitch.", numerator: "H + BB + HBP", denominator: "AB + BB + HBP + SF", eligibility: "Sacrifice bunts and catcher's interference are excluded; sacrifice flies are included.", missing: PA_MISSING, format: "avg", direction: "higher", minSample: 50, unit: "PA", level: "pa", num: "(pa_is_hit OR pa_is_bb OR pa_is_hbp)", den: "is_pa_terminal_pitch AND (pa_is_ab OR pa_is_bb OR pa_is_hbp OR pa_is_sf)" }),
  slg: { name: "Slugging Percentage", abbr: "SLG", group: "Outcomes", definition: "Total bases per at-bat.", numerator: "Total bases", denominator: "At-bats", eligibility: "Same at-bats as batting average.", missing: PA_MISSING, format: "avg", direction: "higher", minSample: 50, unit: "AB", level: "pa", kind: "ratio", num: "pa_total_bases", den: "is_pa_terminal_pitch AND pa_is_ab" },
  ops: { name: "On-Base Plus Slugging", abbr: "OPS", group: "Outcomes", definition: "OBP plus SLG.", numerator: "OBP + SLG", denominator: "Each part keeps its own denominator", eligibility: "See OBP and SLG.", missing: PA_MISSING, format: "avg", direction: "higher", minSample: 50, unit: "PA", level: "pa", kind: "composite", parts: ["obp", "slg"] },
  iso: { name: "Isolated Power", abbr: "ISO", group: "Outcomes", definition: "Slugging minus batting average: extra bases per at-bat.", numerator: "Total bases − hits", denominator: "At-bats", eligibility: "Same at-bats as batting average.", missing: PA_MISSING, format: "avg", direction: "higher", minSample: 50, unit: "AB", level: "pa", kind: "composite", parts: ["slg", "avg"] },
  decision_diff: { name: "Decision Differential", abbr: "Dec Diff", group: "Swing decisions", definition: "Heart-Zone Swing Rate minus Chase Rate, in percentage points. It describes how well he separates pitches to hit from pitches to leave. It is not a run-value model.", numerator: "Heart Swing% − Chase%", denominator: "Each part keeps its own denominator", eligibility: DEC, missing: LOC_MISSING, format: "pp", direction: "higher", minSample: 25, unit: "Heart and out-of-zone pitches", level: "pitch", kind: "composite", parts: ["heart_swing", "chase"] },
} as const satisfies Record<string, Def & { parts?: readonly string[] }>;

export type MetricId = keyof typeof DEFS;
export type CompositeId = "ops" | "iso" | "decision_diff";
export type BaseMetricId = Exclude<MetricId, CompositeId>;

export const METRICS = Object.fromEntries(Object.entries(DEFS).map(([id, d]) => [id, { id, ...d }])) as unknown as Record<MetricId, MetricDef>;
export const METRIC_IDS = Object.keys(METRICS) as MetricId[];

export function isMetricId(v: unknown): v is MetricId {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(METRICS, v);
}

export interface MetricValue {
  id: MetricId;
  /** null when there is no eligible opportunity. Never 0 as a stand-in. */
  value: number | null;
  num: number;
  den: number;
  parts?: MetricValue[];
}

/** Expands composites to the base metrics they need. */
export function baseMetrics(ids: readonly MetricId[]): BaseMetricId[] {
  const out = new Set<BaseMetricId>();
  for (const id of ids) {
    const m = METRICS[id];
    if (m.kind === "composite") m.parts!.forEach((p) => out.add(p));
    else out.add(id as BaseMetricId);
  }
  return [...out];
}

/** Aggregate columns (`<id>_n`, `<id>_d`) for a SELECT list over enriched_pitches. */
export function metricCols(ids: readonly MetricId[]): string {
  return baseMetrics(ids)
    .map((id) => {
      const m = METRICS[id];
      const den = `count(*) FILTER (WHERE ${m.den})`;
      if (m.kind === "count") return `${den} AS ${id}_d`;
      const num =
        m.kind === "rate"
          ? `count(*) FILTER (WHERE (${m.den}) AND ${m.num})`
          : m.kind === "max"
            ? `max(${m.num}) FILTER (WHERE ${m.den})`
            : `CAST(coalesce(sum(${m.num}) FILTER (WHERE ${m.den}), 0) AS DOUBLE)`;
      return `${num} AS ${id}_n, ${den} AS ${id}_d`;
    })
    .join(",\n  ");
}

type AnyRow = Record<string, unknown>;

export function readMetric(row: AnyRow | null | undefined, id: MetricId): MetricValue {
  const m = METRICS[id];
  if (m.kind === "composite") {
    const parts = m.parts!.map((p) => readMetric(row, p));
    const [a, b] = parts;
    const value = a.value === null || b.value === null ? null : id === "ops" ? a.value + b.value : a.value - b.value;
    if (id === "iso") return { id, value, num: a.num - b.num, den: a.den, parts };
    return { id, value, num: a.num, den: Math.min(a.den, b.den), parts };
  }
  const den = Number(row?.[`${id}_d`] ?? 0);
  if (m.kind === "count") return { id, value: den, num: den, den };
  const num = Number(row?.[`${id}_n`] ?? 0);
  if (!den) return { id, value: null, num: 0, den: 0 };
  return { id, value: m.kind === "max" ? num : num / den, num, den };
}

/** Adds rows' numerators/denominators: the only correct way to combine players, counts or periods. */
export function sumRows(rows: AnyRow[], ids: readonly MetricId[]): AnyRow {
  const out: Record<string, number> = {};
  for (const id of baseMetrics(ids)) {
    const max = METRICS[id].kind === "max";
    for (const r of rows) {
      const d = Number(r[`${id}_d`] ?? 0);
      out[`${id}_d`] = (out[`${id}_d`] ?? 0) + d;
      if (METRICS[id].kind === "count") continue;
      const n = Number(r[`${id}_n`] ?? 0);
      out[`${id}_n`] = max ? Math.max(out[`${id}_n`] ?? 0, d ? n : 0) : (out[`${id}_n`] ?? 0) + n;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Formatting (one rule per format, used everywhere)
// ---------------------------------------------------------------------------
export function fmtValue(id: MetricId, v: number | null | undefined, digits?: number): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  switch (METRICS[id].format) {
    case "pct":
      return `${(v * 100).toFixed(digits ?? 1)}%`;
    case "avg":
      return v.toFixed(3).replace(/^(-?)0\./, "$1.");
    case "mph":
      return `${v.toFixed(1)} mph`;
    case "deg":
      return `${v.toFixed(1)}°`;
    case "pp":
      return `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1)}`;
    case "int":
      return Math.round(v).toLocaleString("en-US");
  }
}

/** "(12/40)", "(40 tracked balls in play)", or the two parts of a composite. */
export function fmtSample(v: MetricValue): string {
  const m = METRICS[v.id];
  if (m.kind === "count") return "";
  if (m.kind === "composite" && v.id !== "iso") return `(${v.parts!.map((p) => `${METRICS[p.id].abbr} ${p.num}/${p.den}`).join(", ")})`;
  if (m.kind === "mean" || m.kind === "max") return `(${v.den} ${m.unit})`;
  return `(${v.num}/${v.den})`;
}

export function fmtMetric(v: MetricValue): string {
  const s = fmtSample(v);
  return s ? `${fmtValue(v.id, v.value)} ${s}` : fmtValue(v.id, v.value);
}

const SMALLEST = { pct: 0.0005, pp: 0.0005, avg: 0.0005, mph: 0.05, deg: 0.05, int: 0.5 } as const;
/** A gap that prints as 0.0 is not better or worse. */
const roundsToZero = (id: MetricId, d: number) => Math.abs(d) < SMALLEST[METRICS[id].format];

/** Difference between two values of one metric, in that metric's own unit. */
export function fmtDiff(id: MetricId, d: number | null | undefined): string {
  if (d === null || d === undefined || !Number.isFinite(d)) return "—";
  const sign = roundsToZero(id, d) ? "" : d >= 0 ? "+" : "−";
  const a = Math.abs(d);
  switch (METRICS[id].format) {
    case "pct":
    case "pp":
      return `${sign}${(a * 100).toFixed(1)} pp`;
    case "avg":
      return `${sign}${a.toFixed(3).replace(/^0/, "")}`;
    case "mph":
      return `${sign}${a.toFixed(1)} mph`;
    case "deg":
      return `${sign}${a.toFixed(1)}°`;
    case "int":
      return `${sign}${Math.round(a).toLocaleString("en-US")}`;
  }
}

/** +1 better for the hitter, -1 worse, 0 descriptive or no difference. */
export function evaluate(id: MetricId, diff: number | null | undefined): -1 | 0 | 1 {
  const dir = METRICS[id].direction;
  if (!diff || dir === "neutral" || roundsToZero(id, diff)) return 0;
  return (diff > 0) === (dir === "higher") ? 1 : -1;
}

export function enough(v: MetricValue, min?: number): boolean {
  return v.value !== null && v.den >= (min ?? METRICS[v.id].minSample);
}
