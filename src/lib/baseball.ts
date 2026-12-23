/** Shared baseball vocabulary: pitch types, counts, display names. No statistics live here. */

export const OUR_TEAM_CODE = "ALA_CRI";

export const COUNTS = ["0-0", "0-1", "0-2", "1-0", "1-1", "1-2", "2-0", "2-1", "2-2", "3-0", "3-1", "3-2"] as const;
export type Count = (typeof COUNTS)[number];
export const COUNT_BUCKETS = ["First Pitch", "Hitter Ahead", "Even", "Pitcher Ahead", "Full"] as const;
export type CountBucket = (typeof COUNT_BUCKETS)[number];
export const BUCKET_COUNTS: Record<CountBucket, readonly Count[]> = {
  "First Pitch": ["0-0"],
  "Hitter Ahead": ["1-0", "2-0", "3-0", "2-1", "3-1"],
  Even: ["1-1", "2-2"],
  "Pitcher Ahead": ["0-1", "0-2", "1-2"],
  Full: ["3-2"],
};

export const PITCH_GROUPS = ["Fastball", "Breaking", "Offspeed"] as const;
export type PitchGroup = (typeof PITCH_GROUPS)[number];
export const PITCH_TYPES = ["FF", "SI", "FC", "SL", "ST", "CU", "CH", "FS", "KN", "OT"] as const;
export type PitchType = (typeof PITCH_TYPES)[number];
export const ATTACK_ZONES = ["Heart", "Shadow", "Chase", "Waste"] as const;
export type AttackZone = (typeof ATTACK_ZONES)[number];

export const PITCH_TYPE_NAME: Record<string, string> = {
  FF: "4-Seam", SI: "Sinker", FC: "Cutter", SL: "Slider", ST: "Sweeper", CU: "Curveball", CH: "Changeup", FS: "Splitter", KN: "Knuckleball", OT: "Other",
};
export const PITCH_TYPE_PLURAL: Record<string, string> = {
  FF: "4-seamers", SI: "sinkers", FC: "cutters", SL: "sliders", ST: "sweepers", CU: "curveballs", CH: "changeups", FS: "splitters", KN: "knuckleballs", OT: "other pitches",
};
export const PITCH_TYPE_SINGULAR: Record<string, string> = {
  FF: "4-seamer", SI: "sinker", FC: "cutter", SL: "slider", ST: "sweeper", CU: "curveball", CH: "changeup", FS: "splitter", KN: "knuckleball", OT: "other pitch",
};
export const PITCH_TYPE_GROUP: Record<string, string> = {
  FF: "Fastball", SI: "Fastball", FC: "Fastball", SL: "Breaking", ST: "Breaking", CU: "Breaking", CH: "Offspeed", FS: "Offspeed", KN: "Offspeed", OT: "Other",
};
export const PITCH_GROUP_PLURAL: Record<string, string> = { Fastball: "fastballs", Breaking: "breaking balls", Offspeed: "offspeed pitches", Other: "other pitches" };
export const PITCH_GROUP_SINGULAR: Record<string, string> = { Fastball: "fastball", Breaking: "breaking ball", Offspeed: "offspeed pitch", Other: "other pitch" };

export const HAND_LABEL: Record<string, string> = { R: "RHP", L: "LHP" };
export const RESULT_LABEL: Record<string, string> = {
  HomeRun: "Home run", SacFly: "Sac fly", SacBunt: "Sac bunt", Sacrifice: "Sacrifice", FieldersChoice: "Fielder's choice", HitByPitch: "Hit by pitch",
  CatchersInterference: "Catcher's interference", InPlayUnknown: "In play, no result", Incomplete: "Incomplete",
};
export const CALL_LABEL: Record<string, string> = {
  InPlay: "In play", StrikeCalled: "Called strike", StrikeSwinging: "Swing & miss", FoulBall: "Foul", BallCalled: "Ball", HitByPitch: "Hit by pitch", Unknown: "Unknown",
};

/** "Last, First" → "First Last". A trailing "(TEAM)" qualifier is kept. */
export function displayName(name: string | null | undefined): string {
  if (!name) return "—";
  const m = name.match(/^(.*?)(\s*\([^)]*\))?$/)!;
  const [last, ...rest] = m[1].split(",").map((s) => s.trim());
  const first = rest.join(", ");
  return `${first ? `${first} ${last}` : last}${m[2] ?? ""}`;
}
export function lastName(name: string | null | undefined): string {
  return (name ?? "").split(",")[0].trim() || "—";
}
export function hitterHref(name: string): string {
  return `/hitters/${encodeURIComponent(name)}`;
}
export function fmtDate(d: string | null | undefined): string {
  if (!d) return "—";
  const [y, m, day] = d.slice(0, 10).split("-").map(Number);
  return `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${day}, ${y}`;
}
