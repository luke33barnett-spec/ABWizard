/** Builds small TrackMan-style CSVs pitch by pitch. All players are fictional. */
import { createNodeDb } from "../scripts/node-db";
import { ingestCsvFiles } from "../src/lib/ingest";
import type { IdentityState } from "../src/lib/identity";

export type Call = "B" | "C" | "W" | "F" | "X" | "H" | "IB";
export interface P {
  t?: string; // TaggedPitchType
  c: Call;
  /** catcher's view, + = 1B side */
  x?: number | null;
  z?: number | null;
  v?: number;
  ev?: number;
  la?: number;
  res?: string;
  hit?: string;
  /** overrides */
  count?: [number | string, number | string];
  no?: number;
  pitcher?: string;
  raw?: string; // PitchCall text override
}
export interface PaOpts {
  batter: string;
  team?: string;
  side?: "Right" | "Left";
  hand?: "Right" | "Left";
  pitcher?: string;
  date?: string;
  game?: string;
  inning?: number;
  half?: "Top" | "Bottom";
  pa: number;
  outs?: number;
}
const CALL = { B: "BallCalled", C: "StrikeCalled", W: "StrikeSwinging", F: "FoulBall", X: "InPlay", H: "HitByPitch", IB: "BallIntentional" } as const;
export const HEART = { x: 0, z: 2.5 };
export const EDGE_IN_ZONE = { x: 0.7, z: 2.5 }; // Shadow, in zone
export const LOW = { x: 0, z: 1.2 }; // below the zone: zd 1.3, Shadow
export const WAY_OUT = { x: 2.5, z: 2.5 }; // Waste

let uid = 0;
export const HEADERS = ["PitchNo", "Date", "PAofInning", "PitchofPA", "Pitcher", "PitcherThrows", "PitcherTeam", "Batter", "BatterId", "BatterSide", "BatterTeam", "Inning", "Top/Bottom", "Outs", "Balls", "Strikes", "TaggedPitchType", "PitchCall", "KorBB", "TaggedHitType", "PlayResult", "RelSpeed", "PlateLocHeight", "PlateLocSide", "ExitSpeed", "Angle", "GameID", "PitchUID"];

export function pa(o: PaOpts, pitches: P[]): Record<string, string>[] {
  let b = 0;
  let s = 0;
  return pitches.map((p, i) => {
    const [cb, cs] = p.count ?? [b, s];
    const k = p.c === "C" || p.c === "W" ? s === 2 : false;
    const bb = (p.c === "B" || p.c === "IB") && b === 3;
    const loc = { x: p.x === undefined ? 0 : p.x, z: p.z === undefined ? 2.5 : p.z };
    const row: Record<string, string> = {
      PitchNo: String(++uid), Date: o.date ?? "2026-03-01", PAofInning: String(o.pa), PitchofPA: String(p.no ?? i + 1),
      Pitcher: p.pitcher ?? o.pitcher ?? "Arm, Righty", PitcherThrows: o.hand ?? "Right", PitcherTeam: "OPP",
      Batter: o.batter, BatterId: "", BatterSide: o.side ?? "Right", BatterTeam: o.team ?? "ALA_CRI",
      Inning: String(o.inning ?? 1), "Top/Bottom": o.half ?? "Bottom", Outs: String(o.outs ?? 0), Balls: String(cb), Strikes: String(cs),
      TaggedPitchType: p.t ?? "Fastball", PitchCall: p.raw ?? CALL[p.c], KorBB: k ? "Strikeout" : bb ? "Walk" : "Undefined",
      TaggedHitType: p.hit ?? "Undefined", PlayResult: p.res ?? "Undefined", RelSpeed: p.v === undefined ? "92" : String(p.v),
      // TrackMan stores + toward third base; the mapper flips it into the catcher's view.
      PlateLocHeight: loc.z === null ? "" : String(loc.z), PlateLocSide: loc.x === null ? "" : String(-loc.x),
      ExitSpeed: p.ev === undefined ? "" : String(p.ev), Angle: p.la === undefined ? "" : String(p.la),
      GameID: o.game ?? "20260301-A", PitchUID: `u${uid}`,
    };
    if (p.c === "B" || p.c === "IB") b++;
    else if (p.c !== "X" && p.c !== "H") s = Math.min(2, s + 1);
    return row;
  });
}

export function toCsv(rows: Record<string, string>[], headers = HEADERS): string {
  const q = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [headers.join(","), ...rows.map((r) => headers.map((h) => q(r[h] ?? "")).join(","))].join("\n");
}

export async function dbWith(rows: Record<string, string>[], identity?: IdentityState) {
  const db = await createNodeDb();
  const result = await ingestCsvFiles(db, [{ name: "fixture.csv", text: toCsv(rows) }], undefined, identity);
  return { db, result };
}

/** The hand-calculated hitter. Every expected number below is worked out in tests/metrics.test.ts. */
export function fixtureRows(batter = "Doe, Alex"): Record<string, string>[] {
  return [
    // PA1: single. 0-0 heart take(C), 0-1 low chase whiff, 0-2 heart foul, 0-2 waste ball, 1-2 heart single 100 mph / 10°
    pa({ batter, pa: 1 }, [
      { c: "C" }, { c: "W", ...LOW, t: "Slider", v: 84 }, { c: "F" }, { c: "B", ...WAY_OUT }, { c: "X", ev: 100, la: 10, res: "Single", hit: "LineDrive" },
    ]),
    // PA2: walk on four waste pitches
    pa({ batter, pa: 2 }, [{ c: "B", ...WAY_OUT }, { c: "B", ...WAY_OUT }, { c: "B", ...WAY_OUT }, { c: "B", ...WAY_OUT }]),
    // PA3: strikeout looking on an in-zone curveball
    pa({ batter, pa: 3 }, [{ c: "F" }, { c: "W", ...LOW, t: "Curveball", v: 78 }, { c: "C", ...EDGE_IN_ZONE, t: "Curveball", v: 79 }]),
    // PA4: strikeout swinging, vs LHP
    pa({ batter, pa: 4, hand: "Left", pitcher: "Arm, Lefty" }, [{ c: "W" }, { c: "F" }, { c: "W", ...LOW, t: "Changeup", v: 82 }]),
    // PA5: home run first pitch, 105 mph / 28°
    pa({ batter, pa: 5 }, [{ c: "X", ev: 105, la: 28, res: "HomeRun", hit: "FlyBall" }]),
    // PA6: sac fly 90 mph / 45°
    pa({ batter, pa: 6 }, [{ c: "X", ev: 90, la: 45, res: "Sacrifice", hit: "FlyBall" }]),
    // PA7: sac bunt with a (meaningless) tracked EV
    pa({ batter, pa: 7 }, [{ c: "X", ev: 40, la: -30, res: "Sacrifice", hit: "Bunt" }]),
    // PA8: hit by pitch
    pa({ batter, pa: 8 }, [{ c: "H", ...WAY_OUT }]),
    // PA9: groundout, exit velocity not tracked, location not tracked
    pa({ batter, pa: 9 }, [{ c: "X", x: null, z: null, res: "Out", hit: "GroundBall" }]),
    // PA10: reached on error, 70 mph
    pa({ batter, pa: 10 }, [{ c: "X", ev: 70, la: 5, res: "Error", hit: "GroundBall" }]),
    // PA11: in play, no result recorded → not an at-bat, still a completed PA
    pa({ batter, pa: 11 }, [{ c: "X", ev: 80, la: 5 }]),
    // PA12: tracking stops mid-PA → incomplete
    pa({ batter, pa: 12 }, [{ c: "B", ...WAY_OUT }, { c: "C" }]),
    // PA13: tracking starts at 1-0 (first pitch missing), then a double 95 mph exactly
    pa({ batter, pa: 13 }, [{ c: "X", ev: 95, la: 20, res: "Double", hit: "LineDrive", count: [1, 0], no: 2 }]),
    // PA14: intentional walk: one intentional ball after three ordinary ones
    pa({ batter, pa: 14 }, [{ c: "B", ...WAY_OUT }, { c: "B", ...WAY_OUT }, { c: "B", ...WAY_OUT }, { c: "IB", ...WAY_OUT }]),
  ].flat();
}
