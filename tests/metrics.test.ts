/** Every core metric against numbers worked out by hand from tests/helpers.ts → fixtureRows(). */
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { dbWith, fixtureRows, HEART, LOW, pa } from "./helpers";
import { evaluate, fmtMetric, fmtValue, METRIC_IDS, metricCols, METRICS, readMetric, sumRows, type MetricId } from "../src/lib/stats/registry";
import { bhAdjust, diffInterval, percentileRank, twoPropP, wilson } from "../src/lib/stats/math";

let db: Awaited<ReturnType<typeof dbWith>>["db"];
let row: Record<string, unknown>;
before(async () => {
  db = (await dbWith(fixtureRows())).db;
  [row] = await db.query(`SELECT ${metricCols(METRIC_IDS)} FROM enriched_pitches`);
});
after(() => db.close());

/*
 Pitches: PA1 5, PA2 4, PA3 3, PA4 3, PA5–11 1 each (7), PA12 2, PA13 1, PA14 4 = 29. The intentional ball is not a decision → 28.
 Swings: PA1 W,F,X (3) · PA3 F,W (2) · PA4 W,F,W (3) · PA5,6,7,9,10,11 X (6) · PA13 X (1) = 15. Whiffs: 1+1+2 = 4.
 In zone (tracked): PA1 heart C,F,X (3) · PA3 F + edge C (2) · PA4 W,F (2) · PA5,6,7,10,11 (5) · PA12 C (1) · PA13 (1) = 14; takes = PA1 C, PA3 C, PA12 C = 3.
 Heart = the same minus the PA3 edge curveball = 13; Heart takes = 2.
 Out of zone decisions: PA1 LOW W + waste B (2) · PA2 4 · PA3 LOW W (1) · PA4 LOW W (1) · PA8 HBP (1) · PA12 B (1) · PA14 3 = 13; chases = 3.
 0-0 pitches: PA1–12 and 14 = 13 (PA13 starts at 1-0); swings: PA3,4,5,6,7,9,10,11 = 8.
 Two strikes: PA1 F(0-2),B(0-2),X(1-2) · PA3 C(0-2) · PA4 W(0-2). Swings 3, contact 2.
 EV-eligible: 100,105,90,70,80,95 = 6 (bunt and untracked excluded); ≥95: 3; weak (<80): 1. Sum 540.
 Completed PA: 13 (PA12 incomplete). K 2 (1 looking). BB 2. AB: PA1,3,4,5,9,10,13 = 7. H 3. TB 1+4+2 = 7.
 OBP: (3+2+1)/(7+2+1+1 SF) = 6/11.
*/
const EXPECT: Partial<Record<MetricId, [number, number]>> = {
  pitches: [29, 29], pa: [13, 13], bip: [8, 8],
  swing: [15, 28], take: [13, 28], zone_swing: [11, 14], freeze: [3, 14], heart_swing: [11, 13], heart_take: [2, 13], chase: [3, 13],
  first_pitch_swing: [8, 13], zone_seen: [14, 27], called_strike: [3, 13], csw: [7, 28],
  whiff: [4, 15], contact: [11, 15], zone_contact: [10, 11], chase_contact: [0, 3], foul: [3, 15], in_play: [8, 15],
  two_strike_contact: [2, 3], two_strike_whiff: [1, 3], two_strike_chase: [1, 2], two_strike_freeze: [1, 3],
  hard_hit: [3, 6], weak_contact: [1, 6], avg_ev: [540, 6], max_ev: [105, 6], sweet_spot: [3, 6],
  k: [2, 13], k_looking: [1, 13], bb: [2, 13], avg: [3, 7], obp: [6, 11], slg: [7, 7],
};
for (const [id, [num, den]] of Object.entries(EXPECT) as [MetricId, [number, number]][])
  test(`${METRICS[id].name} = ${num}/${den}`, () => {
    const v = readMetric(row, id);
    assert.deepEqual([v.num, v.den], [num, den]);
  });

test("composites keep their own denominators", () => {
  assert.equal(readMetric(row, "ops").value!.toFixed(6), (6 / 11 + 1).toFixed(6));
  assert.equal(readMetric(row, "iso").value!.toFixed(6), (4 / 7).toFixed(6));
  assert.equal(readMetric(row, "decision_diff").value!.toFixed(6), (11 / 13 - 3 / 13).toFixed(6));
});

test("PA results: sacrifices, errors, interference and unknown results are separated", async () => {
  const rows = await db.query<{ pa_of_inning: number; pa_result: string }>("SELECT pa_of_inning, pa_result FROM enriched_pitches WHERE is_pa_terminal_pitch ORDER BY 1");
  assert.deepEqual(rows.map((r) => r.pa_result), ["Single", "Walk", "Strikeout", "Strikeout", "HomeRun", "SacFly", "SacBunt", "HitByPitch", "Out", "Error", "InPlayUnknown", "Incomplete", "Double", "Walk"]);
  const [ibb] = await db.query<{ n: number }>("SELECT count(*) AS n FROM enriched_pitches WHERE is_pa_terminal_pitch AND pa_is_ibb");
  assert.equal(Number(ibb.n), 1);
});

test("first-pitch swing equals the 0-0 cell of the count matrix even when a PA is missing its first pitch", async () => {
  const [cell] = await db.query(`SELECT ${metricCols(["swing"])} FROM enriched_pitches WHERE count_str = '0-0'`);
  const a = readMetric(row, "first_pitch_swing");
  const b = readMetric(cell, "swing");
  assert.deepEqual([a.num, a.den], [b.num, b.den]);
  const [n] = await db.query<{ n: number }>("SELECT count(*) AS n FROM enriched_pitches WHERE pa_pitch_seq = 1");
  assert.equal(Number(n.n), 14, "the old definition (first tracked pitch of each PA) would have used 14");
});

test("counts: a foul with two strikes does not add a strike; invalid counts are rebuilt from the calls", async () => {
  const batter = "Roe, Sam";
  const { db: d } = await dbWith([
    ...pa({ batter, pa: 1 }, [{ c: "C", count: ["", ""] }, { c: "F", count: ["", ""] }, { c: "F", count: [0, 3] }, { c: "B", count: ["", ""] }, { c: "X", res: "Out", count: ["", ""] }]),
    ...pa({ batter, pa: 2 }, [{ c: "B", no: 2, count: ["", ""] }, { c: "X", no: 3, res: "Out", count: ["", ""] }]),
    ...pa({ batter, pa: 3 }, [{ c: "B" }, { c: "X", res: "Out", count: [0, 1] }]),
  ]);
  const rows = await d.query<{ pa_of_inning: number; count_str: string | null; count_reconstructed: boolean; count_conflict: boolean }>("SELECT pa_of_inning, count_str, count_reconstructed, count_conflict FROM enriched_pitches ORDER BY pa_of_inning, pa_pitch_seq");
  assert.deepEqual(rows.slice(0, 5).map((r) => r.count_str), ["0-0", "0-1", "0-2", "0-2", "1-2"]);
  assert.ok(rows.slice(0, 5).every((r) => r.count_reconstructed));
  assert.deepEqual(rows.slice(5, 7).map((r) => r.count_str), [null, null], "a PA missing its first pitch is never guessed");
  assert.equal(rows[8].count_str, "0-1", "the recorded count is kept");
  assert.equal(rows[8].count_conflict, true, "and flagged");
  d.close();
});

test("foul tips are misses, bunts stay out of exit-velocity stats, automatic balls are not decisions", async () => {
  const batter = "Roe, Sam";
  const { db: d } = await dbWith(pa({ batter, pa: 1 }, [{ c: "F", raw: "Foul Tip" }, { c: "B", raw: "AutomaticBall", x: 2.5 }, { c: "X", ev: 99, la: -20, hit: "Bunt", res: "Out" }]));
  const [r] = await d.query(`SELECT ${metricCols(["whiff", "swing", "hard_hit", "chase"])} FROM enriched_pitches`);
  assert.deepEqual([readMetric(r, "whiff").num, readMetric(r, "whiff").den], [1, 2]);
  assert.equal(readMetric(r, "swing").den, 2);
  assert.deepEqual(readMetric(r, "hard_hit"), { id: "hard_hit", value: null, num: 0, den: 0 });
  assert.equal(readMetric(r, "chase").den, 0);
  d.close();
});

test("sequence columns never cross a PA, a pitching change or a missing pitch", async () => {
  const batter = "Roe, Sam";
  const { db: d } = await dbWith([
    ...pa({ batter, pa: 1 }, [{ c: "C", t: "Slider" }, { c: "F", t: "Curveball", pitcher: "New, Arm" }, { c: "X", res: "Out", pitcher: "New, Arm" }]),
    ...pa({ batter, pa: 2 }, [{ c: "C", t: "Slider" }, { c: "F", t: "Curveball", no: 3 }, { c: "X", res: "Out", no: 4 }]),
  ]);
  const rows = await d.query<{ prev_pitch_type: string | null; pa_has_gap: boolean }>("SELECT prev_pitch_type, pa_has_gap FROM enriched_pitches ORDER BY pa_of_inning, pa_pitch_seq");
  assert.deepEqual(rows.map((r) => r.prev_pitch_type), [null, null, "CU", null, null, "CU"]);
  assert.ok(rows.every((r) => r.pa_has_gap));
  d.close();
});

test("orientation: inside is third-base side for RHH and first-base side for LHH; switch hitters use the side batted", async () => {
  const batter = "Both, Sides";
  const at = { x: -0.6, z: 2.5 }; // catcher's view, 3B side
  const { db: d } = await dbWith([...pa({ batter, pa: 1, side: "Right" }, [{ c: "C", ...at }]), ...pa({ batter, pa: 2, side: "Left", hand: "Right" }, [{ c: "C", ...at }])]);
  const rows = await d.query<{ loc_horizontal_rel: string; plate_loc_side: number }>("SELECT loc_horizontal_rel, plate_loc_side FROM enriched_pitches ORDER BY pa_of_inning");
  assert.deepEqual(rows.map((r) => r.loc_horizontal_rel), ["In", "Away"]);
  assert.ok(rows.every((r) => Number(r.plate_loc_side) === -0.6));
  d.close();
});

test("zone geometry: edges are in the zone; missing coordinates are unknown, not (0,0)", async () => {
  const batter = "Roe, Sam";
  const { db: d } = await dbWith(pa({ batter, pa: 1 }, [{ c: "B", x: 0.83, z: 3.5 }, { c: "B", x: 0.84, z: 2.5 }, { c: "C", x: null, z: null }, { c: "F", ...HEART }, { c: "X", ...LOW, res: "Out" }]));
  const rows = await d.query<{ in_zone: boolean | null; attack_zone: string | null; zone_cell: number | null }>("SELECT in_zone, attack_zone, zone_cell FROM enriched_pitches ORDER BY pa_pitch_seq");
  assert.deepEqual(rows.map((r) => r.in_zone), [true, false, null, true, false]);
  assert.deepEqual(rows.map((r) => r.attack_zone), ["Shadow", "Shadow", null, "Heart", "Shadow"]);
  assert.equal(rows[0].zone_cell, 3);
  assert.equal(rows[3].zone_cell, 5);
  d.close();
});

test("re-importing the same file adds nothing", async () => {
  const rows = fixtureRows();
  const { ingestCsvFiles } = await import("../src/lib/ingest");
  const { toCsv } = await import("./helpers");
  const { db: d } = await dbWith(rows);
  await ingestCsvFiles(d, [{ name: "again.csv", text: toCsv(rows) }]);
  const [n] = await d.query<{ n: number }>("SELECT count(*) AS n FROM enriched_pitches");
  assert.equal(Number(n.n), 29);
  d.close();
});

test("team rates add numerators and denominators instead of averaging percentages", () => {
  const a = { chase_n: 1, chase_d: 2 };
  const b = { chase_n: 10, chase_d: 100 };
  assert.equal(readMetric(sumRows([a, b], ["chase"]), "chase").value, 11 / 102);
});

test("every metric is fully documented", () => {
  for (const id of METRIC_IDS) {
    const m = METRICS[id];
    for (const f of ["name", "abbr", "definition", "numerator", "denominator", "eligibility", "missing", "unit"] as const) assert.ok(m[f], `${id}.${f}`);
  }
  assert.equal(new Set(METRIC_IDS.map((i) => METRICS[i].abbr)).size, METRIC_IDS.length, "abbreviations are unique");
});

test("formatting and direction", () => {
  assert.equal(fmtMetric({ id: "chase", value: 11 / 14, num: 11, den: 14 }), "78.6% (11/14)");
  assert.equal(fmtValue("avg", 0.3125), ".313");
  assert.equal(fmtValue("ops", 1.0452), "1.045");
  assert.equal(fmtValue("chase", null), "—");
  assert.equal(evaluate("k", 0.05), -1);
  assert.equal(evaluate("hard_hit", 0.05), 1);
  assert.equal(evaluate("swing", 0.05), 0);
});

test("statistics helpers", () => {
  const w = wilson(8, 10)!;
  assert.ok(Math.abs(w.lo - 0.4902) < 1e-3 && Math.abs(w.hi - 0.9433) < 1e-3);
  assert.equal(wilson(0, 0), null);
  const d = diffInterval(56, 70, 48, 80)!; // Newcombe (1998) example: 0.0524, 0.3339
  assert.ok(Math.abs(d.lo - 0.0524) < 1e-3 && Math.abs(d.hi - 0.3339) < 1e-3);
  assert.ok(Math.abs(twoPropP(56, 70, 48, 80) - 0.0080) < 1e-3);
  assert.deepEqual(bhAdjust([0.01, 0.04, 0.03, 0.005]).map((x) => +x.toFixed(3)), [0.02, 0.04, 0.04, 0.02]);
  assert.deepEqual([1, 2, 2, 4].map((v) => percentileRank([1, 2, 2, 4], v)), [0, 50, 50, 100]);
  assert.deepEqual([1, 2].map((v) => percentileRank([1, 2], v, false)), [100, 0]);
  assert.equal(percentileRank([5], 5), null);
});

test("the methodology document lists every statistic with its real denominator and minimum", () => {
  const doc = readFileSync(new URL("../docs/METHODOLOGY.md", import.meta.url), "utf8");
  for (const id of METRIC_IDS) {
    const m = METRICS[id];
    assert.ok(doc.includes(`| ${m.name} (${m.abbr}) | ${m.numerator} | ${m.denominator} | ${m.minSample || "—"} |`), m.name);
  }
});
