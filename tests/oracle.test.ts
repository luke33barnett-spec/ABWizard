/**
 * Independent check of the SQL layer: recomputes the core metrics in plain
 * JavaScript straight from the mapper's rows for every demo hitter and compares
 * numerators and denominators with DuckDB. Shares no SQL or flags with the app.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateDemoFiles } from "../src/lib/mock-data";
import { ingestCsvFiles, parseCsvText } from "../src/lib/ingest";
import { mapFile, type NormalizedPitch } from "../src/lib/schema-mapper";
import { createNodeDb } from "../scripts/node-db";
import { metricCols, readMetric, type MetricId } from "../src/lib/stats/registry";

type Tally = Record<string, [number, number]>;
function oracle(rows: NormalizedPitch[]): Map<string, Tally> {
  const uniq = [...new Map(rows.map((r) => [r.pitch_uid, r])).values()];
  const pas = new Map<string, NormalizedPitch[]>();
  for (const r of uniq) {
    const k = [r.game_id, r.inning, r.top_bottom, r.pa_of_inning, r.batter_name].join("#");
    pas.set(k, [...(pas.get(k) ?? []), r]);
  }
  const out = new Map<string, Tally>();
  for (const list of pas.values()) {
    list.sort((a, b) => a.pitch_of_pa! - b.pitch_of_pa!);
    const t = out.get(list[0].batter_name!) ?? {};
    out.set(list[0].batter_name!, t);
    const add = (k: string, n: number | boolean, d: boolean) => {
      if (!d) return;
      t[k] ??= [0, 0];
      t[k][0] += Number(n);
      t[k][1] += 1;
    };
    for (const p of list) {
      const swing = p.pitch_call === "InPlay" || p.pitch_call === "FoulBall" || p.pitch_call === "StrikeSwinging";
      const tracked = p.plate_loc_side !== null && p.plate_loc_height !== null;
      const dx = Math.abs(p.plate_loc_side ?? 0) / 0.83;
      const dz = Math.abs((p.plate_loc_height ?? 0) - 2.5);
      const inZone = tracked && dx <= 1 && dz <= 1;
      const heart = tracked && dx <= 0.67 && dz <= 0.67;
      const known = p.pitch_call !== "Unknown" && !/intentional|automatic|pitchout/i.test(p.pitch_call_raw ?? "");
      add("swing", swing, known);
      add("chase", swing, known && tracked && !inZone);
      add("freeze", !swing, known && inZone);
      add("heart_swing", swing, known && heart);
      add("first_pitch_swing", swing, known && p.balls === 0 && p.strikes === 0);
      add("whiff", p.pitch_call === "StrikeSwinging", swing);
      add("two_strike_contact", p.pitch_call !== "StrikeSwinging", swing && p.strikes === 2);
      add("zone_contact", p.pitch_call !== "StrikeSwinging", swing && inZone);
      const ev = p.pitch_call === "InPlay" && p.exit_speed !== null && !/bunt/i.test(p.hit_type ?? "");
      add("hard_hit", (p.exit_speed ?? 0) >= 95, ev);
    }
    const end = list[list.length - 1];
    let res = [...list].reverse().find((p) => p.event_result)?.event_result ?? null;
    if (!res && end.strikes === 2 && /^Strike/.test(end.pitch_call)) res = "Strikeout";
    if (!res && end.balls === 3 && end.pitch_call === "BallCalled") res = "Walk";
    if (!res && end.pitch_call === "HitByPitch") res = "HitByPitch";
    res ??= end.pa_result_hint;
    if (!res) continue;
    const bases = { Single: 1, Double: 2, Triple: 3, HomeRun: 4 }[res] ?? 0;
    const bunt = /bunt/i.test(end.hit_type ?? "");
    const ab = bases > 0 || ["Out", "Error", "FieldersChoice", "Strikeout"].includes(res);
    const sf = /^Sac/.test(res) && res !== "SacBunt" && !bunt;
    add("k", res === "Strikeout", true);
    add("k_looking", res === "Strikeout" && end.pitch_call === "StrikeCalled", true);
    add("bb", res === "Walk", true);
    add("avg", bases > 0, ab);
    add("slg", bases, ab);
    add("obp", bases > 0 || res === "Walk" || res === "HitByPitch", ab || sf || res === "Walk" || res === "HitByPitch");
  }
  return out;
}

test("SQL metrics equal an independent JavaScript computation for every demo hitter", async () => {
  const files = generateDemoFiles();
  const rows = files.flatMap((f) => {
    const { records, headers } = parseCsvText(f.text);
    return mapFile(records, headers, { fileName: f.name }).rows;
  });
  const truth = oracle(rows);
  const db = await createNodeDb();
  await ingestCsvFiles(db, files);
  const ids: MetricId[] = ["swing", "chase", "freeze", "heart_swing", "first_pitch_swing", "whiff", "two_strike_contact", "zone_contact", "hard_hit", "k", "k_looking", "bb", "avg", "slg", "obp"];
  const sql = await db.query(`SELECT batter_source_name AS b, ${metricCols(ids)} FROM enriched_pitches GROUP BY 1`);
  assert.ok(sql.length > 50);
  let compared = 0;
  for (const r of sql)
    for (const id of ids) {
      const v = readMetric(r, id);
      const [n, d] = truth.get(String(r.b))![id] ?? [0, 0];
      assert.deepEqual([v.num, v.den], [d ? n : 0, d], `${id} for ${r.b}`);
      compared++;
    }
  console.log(`compared ${compared} hitter × metric values`);
  db.close();
});
