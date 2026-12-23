/**
 * THE filter layer. Every screen, the scanner and Ask ABWizard describe "which
 * pitches" with a `PitchFilter`, and this file is the only place one becomes
 * SQL. Column names and operators come from this file; every value is either
 * checked against a fixed list or passed as a bound parameter.
 */
import {
  ATTACK_ZONES, COUNT_BUCKETS, COUNTS, fmtDate, PITCH_GROUP_PLURAL, PITCH_GROUPS, PITCH_TYPE_PLURAL, PITCH_TYPES,
  type AttackZone, type Count, type CountBucket, type PitchGroup, type PitchType,
} from "@/lib/baseball";

export type VLoc = "Up" | "Middle" | "Down";
export type HLoc = "In" | "Middle" | "Away";
export type PaResult = "Single" | "Double" | "Triple" | "HomeRun" | "Out" | "SacFly" | "SacBunt" | "Sacrifice" | "Error" | "FieldersChoice" | "Walk" | "Strikeout" | "HitByPitch";

export interface PitchFilter {
  team?: string; // batter's team code; undefined = every batter
  batters?: string[]; // canonical names
  excludeBatters?: string[];
  pitcherHand?: "R" | "L";
  batterSide?: "R" | "L";
  /** Types and groups are OR'd together: "sliders and all fastballs". */
  pitchTypes?: PitchType[];
  pitchGroups?: PitchGroup[];
  /** Counts and buckets are OR'd together. */
  counts?: Count[];
  buckets?: CountBucket[];
  twoStrikes?: boolean;
  attackZones?: AttackZone[];
  inZone?: boolean;
  vertical?: VLoc[];
  horizontal?: HLoc[];
  /** Past an edge of the strike zone, relative to the batter. */
  beyond?: ("below" | "above" | "inside" | "outside")[];
  zoneCells?: number[];
  veloMin?: number;
  veloMax?: number;
  /** Strictly faster / slower than. */
  veloOver?: number;
  veloUnder?: number;
  dateFrom?: string;
  dateTo?: string;
  gameIds?: string[];
  excludeGameIds?: string[];
  /** Each hitter's most recent N completed PAs / games, before pitch-level filters. */
  lastPA?: number;
  lastGames?: number;
  /** Recency range, e.g. [51, 100] = the 50 PAs before the last 50. */
  paRange?: [number, number];
  gameRange?: [number, number];
  risp?: boolean;
  outs?: 0 | 1 | 2;
  swing?: boolean;
  calls?: ("InPlay" | "StrikeCalled" | "StrikeSwinging" | "FoulBall" | "BallCalled" | "HitByPitch")[];
  hardHit?: boolean;
  terminal?: boolean;
  paResults?: PaResult[];
  kLooking?: boolean;
  /** The previous pitch of the same PA (same pitcher, nothing missing in between). */
  prev?: { pitchTypes?: PitchType[]; pitchGroups?: PitchGroup[]; vertical?: VLoc[]; horizontal?: HLoc[]; swing?: boolean; calls?: string[] };
}

/** Collects bound values. `inline` mode produces a literal-only string for screens that compose SQL text. */
export class Binder {
  readonly params: (string | number)[] = [];
  constructor(private readonly inline = false) {}
  v(value: string | number): string {
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw new Error("Invalid number in filter");
      if (this.inline) return String(value);
    } else if (this.inline) return sqlStr(value);
    this.params.push(value);
    return "?";
  }
}

export function sqlStr(s: string): string {
  return `'${s.replace(/\0/g, "").replace(/'/g, "''")}'`;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CALLS = ["InPlay", "StrikeCalled", "StrikeSwinging", "FoulBall", "BallCalled", "HitByPitch"] as const;
const RESULTS = ["Single", "Double", "Triple", "HomeRun", "Out", "SacFly", "SacBunt", "Sacrifice", "Error", "FieldersChoice", "Walk", "Strikeout", "HitByPitch"] as const;

/** Allowlisted values only; anything else throws rather than being passed through. */
function oneOf<T extends string>(vals: readonly string[], allowed: readonly T[], what: string): string {
  for (const v of vals) if (!(allowed as readonly string[]).includes(v)) throw new Error(`Unknown ${what}: ${v}`);
  return vals.map((v) => sqlStr(v)).join(", ");
}

/** `a` is an optional table alias with its dot, e.g. "p1.". */
export function conditions(f: PitchFilter, b: Binder, a = ""): string[] {
  const out: string[] = [];
  const list = (vals: string[]) => vals.map((v) => b.v(v)).join(", ");
  const day = (d: string) => {
    if (!DATE_RE.test(d)) throw new Error(`Invalid date: ${d}`);
    return `CAST(${b.v(d)} AS DATE)`;
  };
  if (f.team) out.push(`${a}batter_team = ${b.v(f.team)}`);
  if (f.batters?.length) out.push(`${a}batter_name IN (${list(f.batters)})`);
  if (f.excludeBatters?.length) out.push(`${a}batter_name NOT IN (${list(f.excludeBatters)})`);
  if (f.pitcherHand) out.push(`${a}pitcher_throws = ${oneOf([f.pitcherHand], ["R", "L"], "hand")}`);
  if (f.batterSide) out.push(`${a}batter_side = ${oneOf([f.batterSide], ["R", "L"], "side")}`);
  const types: string[] = [];
  if (f.pitchTypes?.length) types.push(`${a}pitch_type IN (${oneOf(f.pitchTypes, PITCH_TYPES, "pitch type")})`);
  if (f.pitchGroups?.length) types.push(`${a}pitch_group IN (${oneOf(f.pitchGroups, PITCH_GROUPS, "pitch family")})`);
  if (types.length) out.push(types.length > 1 ? `(${types.join(" OR ")})` : types[0]);
  const counts: string[] = [];
  if (f.counts?.length) counts.push(`${a}count_str IN (${oneOf(f.counts, COUNTS, "count")})`);
  if (f.buckets?.length) counts.push(`${a}count_bucket IN (${oneOf(f.buckets, COUNT_BUCKETS, "count group")})`);
  if (counts.length) out.push(counts.length > 1 ? `(${counts.join(" OR ")})` : counts[0]);
  if (f.twoStrikes !== undefined) out.push(f.twoStrikes ? `${a}two_strikes` : `NOT ${a}two_strikes`);
  if (f.attackZones?.length) out.push(`${a}attack_zone IN (${oneOf(f.attackZones, ATTACK_ZONES, "zone")})`);
  if (f.inZone !== undefined) out.push(`${a}in_zone = ${f.inZone ? "TRUE" : "FALSE"}`);
  if (f.vertical?.length) out.push(`${a}loc_vertical IN (${oneOf(f.vertical, ["Up", "Middle", "Down"], "height")})`);
  if (f.horizontal?.length) out.push(`${a}loc_horizontal_rel IN (${oneOf(f.horizontal, ["In", "Middle", "Away"], "side")})`);
  for (const e of f.beyond ?? []) {
    if (e === "below") out.push(`${a}plate_loc_height < 1.5`);
    else if (e === "above") out.push(`${a}plate_loc_height > 3.5`);
    else if (e === "inside") out.push(`${a}inside_offset > 0.83`);
    else if (e === "outside") out.push(`${a}inside_offset < -0.83`);
    else throw new Error("Unknown edge");
  }
  if (f.zoneCells?.length) out.push(`${a}zone_cell IN (${f.zoneCells.map((c) => b.v(Math.trunc(c))).join(", ")})`);
  if (f.veloMin !== undefined) out.push(`${a}rel_speed >= ${b.v(f.veloMin)}`);
  if (f.veloMax !== undefined) out.push(`${a}rel_speed <= ${b.v(f.veloMax)}`);
  if (f.veloOver !== undefined) out.push(`${a}rel_speed > ${b.v(f.veloOver)}`);
  if (f.veloUnder !== undefined) out.push(`${a}rel_speed < ${b.v(f.veloUnder)}`);
  if (f.dateFrom) out.push(`${a}game_date >= ${day(f.dateFrom)}`);
  if (f.dateTo) out.push(`${a}game_date <= ${day(f.dateTo)}`);
  if (f.gameIds) out.push(f.gameIds.length ? `${a}game_id IN (${list(f.gameIds)})` : "FALSE");
  if (f.excludeGameIds?.length) out.push(`${a}game_id NOT IN (${list(f.excludeGameIds)})`);
  if (f.lastPA) out.push(`${a}pa_recency <= ${b.v(f.lastPA)}`);
  if (f.lastGames) out.push(`${a}game_recency <= ${b.v(f.lastGames)}`);
  if (f.paRange) out.push(`${a}pa_recency BETWEEN ${b.v(f.paRange[0])} AND ${b.v(f.paRange[1])}`);
  if (f.gameRange) out.push(`${a}game_recency BETWEEN ${b.v(f.gameRange[0])} AND ${b.v(f.gameRange[1])}`);
  if (f.risp !== undefined) out.push(`${a}risp = ${f.risp ? "TRUE" : "FALSE"}`);
  if (f.outs !== undefined) out.push(`${a}outs = ${b.v(f.outs)}`);
  if (f.swing !== undefined) out.push(f.swing ? `${a}is_swing` : `${a}is_take`);
  if (f.calls?.length) out.push(`${a}pitch_call IN (${oneOf(f.calls, CALLS, "pitch call")})`);
  if (f.hardHit) out.push(`${a}has_ev AND ${a}exit_speed >= 95`);
  if (f.terminal) out.push(`${a}is_pa_terminal_pitch`);
  if (f.paResults?.length) out.push(`${a}pa_result IN (${oneOf(f.paResults, RESULTS, "result")})`);
  if (f.kLooking) out.push(`${a}pa_is_k_looking`);
  const p = f.prev;
  if (p) {
    const pt: string[] = [];
    if (p.pitchTypes?.length) pt.push(`${a}prev_pitch_type IN (${oneOf(p.pitchTypes, PITCH_TYPES, "pitch type")})`);
    if (p.pitchGroups?.length) pt.push(`${a}prev_pitch_group IN (${oneOf(p.pitchGroups, PITCH_GROUPS, "pitch family")})`);
    if (pt.length) out.push(pt.length > 1 ? `(${pt.join(" OR ")})` : pt[0]);
    if (p.vertical?.length) out.push(`${a}prev_loc_vertical IN (${oneOf(p.vertical, ["Up", "Middle", "Down"], "height")})`);
    if (p.horizontal?.length) out.push(`${a}prev_loc_horizontal_rel IN (${oneOf(p.horizontal, ["In", "Middle", "Away"], "side")})`);
    if (p.swing !== undefined) out.push(`${a}prev_is_swing = ${p.swing ? "TRUE" : "FALSE"}`);
    if (p.calls?.length) out.push(`${a}prev_pitch_call IN (${oneOf(p.calls, CALLS, "pitch call")})`);
  }
  return out;
}

/** WHERE text with bound parameters. */
export function whereBound(f: PitchFilter, b: Binder, a = ""): string {
  return conditions(f, b, a).join(" AND ") || "TRUE";
}

/** WHERE text with escaped literals, for screens (values come from pickers, not free text). */
export function whereSql(f: PitchFilter, a = ""): string {
  return whereBound(f, new Binder(true), a);
}

/** Merges filters; later ones win field by field. */
export function mergeFilters(...fs: (PitchFilter | undefined)[]): PitchFilter {
  return Object.assign({}, ...fs.map((f) => Object.fromEntries(Object.entries(f ?? {}).filter(([, v]) => v !== undefined))));
}

const LOC_WORD: Record<string, string> = { Up: "up", Down: "down", Middle: "middle", In: "in", Away: "away" };

/** Short human labels, one per active condition, for chips and "applied filters" lines. */
export function describeFilter(f: PitchFilter): { key: keyof PitchFilter; label: string }[] {
  const out: { key: keyof PitchFilter; label: string }[] = [];
  const add = (key: keyof PitchFilter, label: string) => out.push({ key, label });
  if (f.pitchTypes?.length) add("pitchTypes", f.pitchTypes.map((t) => PITCH_TYPE_PLURAL[t]).join(", "));
  if (f.pitchGroups?.length) add("pitchGroups", f.pitchGroups.map((t) => PITCH_GROUP_PLURAL[t]).join(", "));
  if (f.counts?.length) add("counts", `${f.counts.join(", ")} count${f.counts.length > 1 ? "s" : ""}`);
  if (f.buckets?.length) add("buckets", f.buckets.map((x) => ({ "First Pitch": "first pitch", "Hitter Ahead": "hitter ahead", Even: "even counts", "Pitcher Ahead": "hitter behind", Full: "full count" })[x]).join(", "));
  if (f.twoStrikes !== undefined) add("twoStrikes", f.twoStrikes ? "two strikes" : "fewer than two strikes");
  if (f.pitcherHand) add("pitcherHand", `vs ${f.pitcherHand}HP`);
  if (f.batterSide) add("batterSide", `batting ${f.batterSide === "R" ? "right" : "left"}`);
  if (f.attackZones?.length) add("attackZones", `${f.attackZones.join("/")} zone`);
  if (f.inZone !== undefined) add("inZone", f.inZone ? "in the zone" : "out of the zone");
  if (f.vertical?.length) add("vertical", f.vertical.map((v) => LOC_WORD[v]).join("/"));
  if (f.horizontal?.length) add("horizontal", f.horizontal.map((v) => LOC_WORD[v]).join("/"));
  if (f.beyond?.length) add("beyond", f.beyond.map((e) => ({ below: "below the zone", above: "above the zone", inside: "inside off the plate", outside: "away off the plate" })[e]).join(", "));
  if (f.veloMin !== undefined && f.veloMax !== undefined) add("veloMin", `${f.veloMin}–${f.veloMax} mph`);
  else if (f.veloMin !== undefined) add("veloMin", `${f.veloMin}+ mph`);
  else if (f.veloMax !== undefined) add("veloMax", `${f.veloMax} mph or slower`);
  if (f.veloOver !== undefined) add("veloOver", `over ${f.veloOver} mph`);
  if (f.veloUnder !== undefined) add("veloUnder", `under ${f.veloUnder} mph`);
  if (f.dateFrom && f.dateTo) add("dateFrom", `${fmtDate(f.dateFrom)} – ${fmtDate(f.dateTo)}`);
  else if (f.dateFrom) add("dateFrom", `since ${fmtDate(f.dateFrom)}`);
  else if (f.dateTo) add("dateTo", `through ${fmtDate(f.dateTo)}`);
  if (f.lastPA) add("lastPA", `last ${f.lastPA} PA`);
  if (f.lastGames) add("lastGames", `last ${f.lastGames} games`);
  if (f.paRange) add("paRange", `PA ${f.paRange[0]}–${f.paRange[1]} back`);
  if (f.gameRange) add("gameRange", `games ${f.gameRange[0]}–${f.gameRange[1]} back`);
  if (f.gameIds) add("gameIds", `${f.gameIds.length} selected games`);
  if (f.risp !== undefined) add("risp", f.risp ? "runners in scoring position" : "no runners in scoring position");
  if (f.outs !== undefined) add("outs", `${f.outs} out${f.outs === 1 ? "" : "s"}`);
  if (f.swing !== undefined) add("swing", f.swing ? "swings only" : "takes only");
  if (f.calls?.length) add("calls", f.calls.map((c) => ({ InPlay: "in play", StrikeCalled: "called strikes", StrikeSwinging: "swings and misses", FoulBall: "fouls", BallCalled: "balls", HitByPitch: "hit by pitch" })[c]).join(", "));
  if (f.hardHit) add("hardHit", "hard-hit balls");
  if (f.paResults?.length) add("paResults", `PA ended in: ${f.paResults.join(", ")}`);
  if (f.kLooking) add("kLooking", "struck out looking");
  if (f.prev) {
    const what = [...(f.prev.pitchTypes ?? []).map((t) => PITCH_TYPE_PLURAL[t]), ...(f.prev.pitchGroups ?? []).map((t) => PITCH_GROUP_PLURAL[t])].join("/");
    const where = [...(f.prev.vertical ?? []), ...(f.prev.horizontal ?? [])].map((v) => LOC_WORD[v]).join("-and-");
    add("prev", `right after ${[what || "a pitch", where].filter(Boolean).join(" ")}`);
  }
  return out;
}

const PITCH_FIELDS: (keyof PitchFilter)[] = ["pitchTypes", "pitchGroups", "counts", "buckets", "twoStrikes", "attackZones", "inZone", "vertical", "horizontal", "beyond", "zoneCells", "veloMin", "veloMax", "veloOver", "veloUnder", "risp", "outs", "swing", "calls", "hardHit", "terminal", "paResults", "kLooking", "prev", "pitcherHand", "batterSide"];
/** Who/when only: qualification counts every plate appearance, whatever pitch filters are on. */
export function overallScope(f: PitchFilter): PitchFilter {
  const o = { ...f };
  for (const k of PITCH_FIELDS) delete o[k];
  return o;
}
