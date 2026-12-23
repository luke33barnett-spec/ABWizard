import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { generateDemoFiles } from "../src/lib/mock-data";
import { ingestCsvFiles } from "../src/lib/ingest";
import { createNodeDb } from "../scripts/node-db";
import { rateLabel, runScan, type Finding, type ScanResult, type ScanRun } from "../src/lib/scanner";
import { whereSql } from "../src/lib/stats/filters";
import { METRICS, metricCols, readMetric } from "../src/lib/stats/registry";

let db: Awaited<ReturnType<typeof createNodeDb>>;
let res: ScanResult;
let run: ScanRun;
const where = whereSql({ team: "ALA_CRI" });
before(async () => {
  db = await createNodeDb();
  await ingestCsvFiles(db, generateDemoFiles());
  run = (sql) => db.query(sql);
  res = await runScan(run, { where, minN: 5 });
});
after(() => db.close());

const find = (h: string, pred: (f: Finding) => boolean) => res.findings.find((f) => f.hitter === h && pred(f));
const passive = (f: Finding) => (f.metric === "swing" ? f.delta < 0 : f.delta > 0);
const planted: [string, string, (f: Finding) => boolean][] = [
  ["takes breaking balls when ahead", "Tidwell, Jace", (f) => f.dims.includes("Breaking") && f.dims.some((d) => ["Hitter Ahead", "1-0", "2-0", "2-1", "3-1"].includes(d)) && passive(f)],
  ["takes two-strike breaking balls in the zone", "Tidwell, Jace", (f) => f.topic === "freeze" && f.delta > 0],
  ["chases sliders after an elevated 4-seamer", "Mercer, Cole", (f) => f.probeId.startsWith("pair") && f.dims[0] === "FF" && f.delta > 0],
  ["swings at first-pitch fastballs", "Ruffin, Dax", (f) => f.dims.includes("Fastball") && f.delta > 0 && (f.dims.includes("0-0") || f.dims.includes("First Pitch") || f.probeId === "first-pitch-swing")],
  ["chases LHP breaking balls", "Okafor, Miles", (f) => f.probeId === "hand-group-chase" && f.dims[0] === "L" && f.dims[1] === "Breaking"],
  ["takes two-strike curveballs", "Okafor, Miles", (f) => f.probeId === "two-strike-type-freeze" && f.dims[0] === "CU"],
  ["chases right after a miss", "Bledsoe, Tanner", (f) => f.probeId === "after-prev-result-chase" && /swinging through/.test(f.dims[0])],
  ["misses soft stuff after two fastballs", "Vance, Eli", (f) => f.probeId === "hs3-whiff" && f.dims[0] === "HHS"],
  ["takes the first pitch", "Vance, Eli", (f) => (f.dims.includes("0-0") || f.dims.includes("First Pitch") || f.probeId === "first-pitch-swing") && passive(f)],
];
for (const [label, h, pred] of planted) test(`rediscovers a planted tendency: ${h} ${label}`, () => assert.ok(find(h, pred)));

test("every finding's numbers reproduce from its own drill-down filter", async () => {
  for (const f of res.findings) {
    const [r] = await db.query(`SELECT ${metricCols([f.metric])} FROM enriched_pitches WHERE ${where} AND batter_name = ? AND ${f.cellSql}`, [f.hitter]).catch((e) => { throw new Error(`${f.id}: ${e.message}`); });
    const v = readMetric(r, f.metric);
    assert.deepEqual([v.num, v.den], [f.value.num, f.value.den], f.id);
  }
});

test("findings are complete, ranked, and honest about evidence", () => {
  assert.ok(res.findings.length > 20);
  for (const [i, f] of res.findings.entries()) {
    assert.ok(f.headline && f.review && f.comparison.label && f.comparison.den > 0 && f.pas > 0);
    assert.ok(f.p <= 0.05 && f.q >= f.p && f.value.den >= 10);
    if (f.evidence === "Strong") assert.ok(f.q <= 0.05 && f.value.den >= 25);
    if (f.value.den < 25) assert.ok(f.warning && f.evidence !== "Strong");
    if (i) assert.ok(res.findings[i - 1].score >= f.score);
    if (METRICS[f.metric].direction === "neutral") assert.equal(f.tone, "habit");
    assert.ok(!/significant|because|causes/i.test(f.headline + f.review), f.headline);
  }
});

test("evidence names its statistic when the headline states the opposite rate", () => {
  assert.equal(rateLabel({ headline: "Takes 95.0% of fastballs", value: { num: 5, den: 100 }, metric: "swing" }), "Swing Rate ");
  assert.equal(rateLabel({ headline: "Swings at 73.0% of 4-seamers", value: { num: 73, den: 100 }, metric: "swing" }), "");
});

test("pure noise yields almost nothing labelled Strong", async () => {
  // Shuffle hitters across PAs: every real difference between hitters disappears.
  await db.exec(`CREATE OR REPLACE TABLE real_copy AS SELECT * FROM enriched_pitches`);
  await db.exec(`CREATE OR REPLACE TABLE enriched_pitches AS SELECT p.* REPLACE (n.name AS batter_name) FROM real_copy p
    JOIN (SELECT pa_uid, (list_value('A','B','C','D','E','F','G','H','I','J'))[1 + CAST(hash(pa_uid || 'x') % 10 AS INTEGER)] AS name FROM (SELECT DISTINCT pa_uid FROM real_copy)) n USING (pa_uid)`);
  const noise = await runScan(run, { where, minN: 5 });
  await db.exec("CREATE OR REPLACE TABLE enriched_pitches AS SELECT * FROM real_copy");
  const strong = noise.findings.filter((f) => f.evidence === "Strong").length;
  console.log(`noise: ${noise.cells} cells, ${noise.findings.length} findings, ${strong} strong; real: ${res.cells} cells, ${res.findings.length} findings, ${res.findings.filter((f) => f.evidence === "Strong").length} strong, ${Math.round(res.ms)}ms`);
  assert.ok(strong <= 3);
});

test("cancelling stops the scan and cleans up", async () => {
  const ac = new AbortController();
  let calls = 0;
  const abortable: ScanRun = async (sql, o) => {
    if (o?.signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    if (++calls === 5) ac.abort();
    return db.query(sql);
  };
  await assert.rejects(runScan(abortable, { where, minN: 5, signal: ac.signal }), /Cancelled/);
  const left = await db.query("SELECT table_name FROM information_schema.tables WHERE table_name LIKE 'scan_work%'");
  assert.equal(left.length, 0);
});

test("one failing check does not lose the others, and progress reaches the end", async () => {
  let n = 0;
  const seen: number[] = [];
  const flaky: ScanRun = async (sql) => {
    if (++n === 4) throw new Error("boom");
    return db.query(sql);
  };
  const warn = console.warn;
  console.warn = () => undefined;
  const r = await runScan(flaky, { where, minN: 5, onProgress: (p) => seen.push(p.done / p.total) });
  console.warn = warn;
  assert.equal(r.failed.length, 1);
  assert.ok(r.findings.length > 10);
  assert.equal(seen.at(-1), 1);
});

test("an empty selection returns no findings", async () => {
  const r = await runScan(run, { where: "FALSE", minN: 5 });
  assert.equal(r.findings.length, 0);
});
