/** The same statistic must be the same number on every screen, plus checks of the libraries behind those screens. */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createNodeDb } from "../scripts/node-db";
import { answerQuestion, type AskContext } from "../src/lib/ask/engine";
import { describeHitter, percentile, similarHitters, traitSql } from "../src/lib/dna";
import { getDatasetSummary, ingestCsvFiles } from "../src/lib/ingest";
import { changeComparison, teamInsights } from "../src/lib/insights";
import { generateDemoFiles } from "../src/lib/mock-data";
import { DEFAULT_FILTERS, globalToFilter, parseSavedFilters, seasonsFrom, type FilterContext } from "../src/lib/periods";
import { matesOf, mixAdjusted, rosterSql, splitSql, toSplits, type RosterRow } from "../src/lib/profile";
import { buildReport } from "../src/lib/report";
import { column, PRESETS, rosterCsv, situationalIndex, situationalSql } from "../src/lib/roster-columns";
import { runScan } from "../src/lib/scanner";
import { analyzeSequence, commonSequencesSql } from "../src/lib/sequence";
import { Binder, mergeFilters, whereSql, type PitchFilter } from "../src/lib/stats/filters";
import { wilson } from "../src/lib/stats/math";
import { METRIC_IDS, METRICS, readMetric, sumRows, type MetricId, type MetricValue } from "../src/lib/stats/registry";
import { perPaSql, rolling, toGames } from "../src/lib/stats/rolling";
import { changes, cutRows, describeChanges, TREND_METRICS } from "../src/lib/trends";

let db: Awaited<ReturnType<typeof createNodeDb>>;
let ctx: FilterContext;
const base: PitchFilter = { team: "ALA_CRI" };
before(async () => {
  db = await createNodeDb();
  await ingestCsvFiles(db, generateDemoFiles());
  const s = (await getDatasetSummary(db, "ALA_CRI"))!;
  ctx = { seasons: seasonsFrom(s.gameList), customPeriods: [], gameTags: {}, gameIds: s.gameList.map((g) => g.game_id) };
});
after(() => db.close());
const roster = async (f: PitchFilter = base) => (await db.query(rosterSql(f))).map((r) => ({ ...r, overall_pa: Number(r.overall_pa) })) as RosterRow[];
const perPa = (f: PitchFilter, metrics: readonly MetricId[] = TREND_METRICS) => { const b = new Binder(); return db.query(perPaSql(f, metrics, b), b.params); };
const frac = (v: MetricValue) => `${v.num}/${v.den}`;
const EVERYWHERE: MetricId[] = ["swing", "chase", "whiff", "contact", "freeze", "heart_swing", "hard_hit", "k", "bb", "avg", "obp", "slg", "ops"];

test("Team, Profile, count matrix, Trends and Ask give one number for each statistic, with and without filters", async () => {
  const filters: PitchFilter[] = [base, { ...base, pitcherHand: "L" }, { ...base, dateFrom: "2026-01-01" }, { ...base, pitchGroups: ["Breaking"] }];
  for (const f of filters) {
    const rows = await roster(f);
    const team = sumRows(rows, METRIC_IDS);
    const ask: AskContext = { run: (q, p) => db.query(q, p), base: f, baseLabel: "", teamLabel: "Alabama", minPA: 50, minN: 10, teamPlayers: rows.map((r) => r.batter_name) };
    const totals = await answerQuestion({ intent: "stat", metrics: EVERYWHERE, players: [], filter: {} }, ask);
    for (const m of EVERYWHERE) assert.equal(frac(totals.table!.rows[0].cells[m] as MetricValue), frac(readMetric(team, m)), `team ${m}`);
    for (const r of rows.slice(0, 4)) {
      const h = r.batter_name;
      const profile = toSplits(await db.query(splitSql(whereSql(f), h, {}, METRIC_IDS)), []).get("")!;
      const counts = toSplits(await db.query(splitSql(whereSql(f), h, { c: "count_str" }, METRIC_IDS)), ["c"]);
      const trend = sumRows(await perPa(mergeFilters(f, { batters: [h] }), EVERYWHERE), EVERYWHERE);
      const a = await answerQuestion({ intent: "stat", metrics: EVERYWHERE, players: [h], filter: {} }, ask);
      for (const m of EVERYWHERE) {
        const want = frac(readMetric(r, m));
        assert.equal(frac(readMetric(profile.me, m)), want, `profile ${h} ${m}`);
        assert.equal(frac(readMetric(profile.mates, m)), frac(readMetric(matesOf(rows, h, [m]), m)), `teammates ${h} ${m}`);
        assert.equal(frac(readMetric(trend, m)), want, `trend ${h} ${m}`);
        assert.equal(frac(a.table!.rows[0].cells[m] as MetricValue), want, `ask ${h} ${m}`);
        if (METRICS[m].level === "pitch") assert.equal(frac(readMetric(sumRows([...counts.values()].flatMap((s) => (s.me ? [s.me] : [])), [m]), m)), want, `count matrix ${h} ${m}`);
      }
    }
  }
});

test("Auto-Scout's hitter and teammate numbers match a profile split on the same pitches", async () => {
  const res = await runScan((sql) => db.query(sql), { where: whereSql(base), minN: 5 });
  const list = res.findings.filter((f) => /teammates/.test(f.comparison.label)).slice(0, 25);
  assert.ok(list.length > 10);
  for (const f of list) {
    const s = toSplits(await db.query(splitSql(whereSql(base), f.hitter, {}, [f.metric], f.cellSql)), []).get("")!;
    assert.deepEqual([readMetric(s.me, f.metric).num, readMetric(s.me, f.metric).den], [f.value.num, f.value.den], f.id);
    assert.deepEqual([readMetric(s.mates, f.metric).num, readMetric(s.mates, f.metric).den], [f.comparison.num, f.comparison.den], f.id);
  }
});

test("two- and three-pitch sequences match a separately written window query", async () => {
  const run = (q: string, p?: (string | number)[]) => db.query(q, p);
  const scope: PitchFilter = { batters: ["Mercer, Cole"] };
  const r = await analyzeSequence(run, [{ pitchTypes: ["FF"] }, { pitchTypes: ["SL"] }], scope);
  const w = `WITH s AS (SELECT *, lag(pitch_type) OVER w AS a, lag(pitch_type, 2) OVER w AS aa FROM pitches_raw WHERE batter_name = 'Mercer, Cole' WINDOW w AS (PARTITION BY game_id, inning, top_bottom, pa_of_inning ORDER BY pitch_of_pa))
    SELECT count(*)::INT n, (count(*) FILTER (WHERE pitch_call IN ('StrikeSwinging','FoulBall','InPlay')))::INT sw FROM s WHERE pitch_type = 'SL'`;
  const [two] = await db.query(`${w} AND a = 'FF'`);
  assert.deepEqual([readMetric(r.matched, "swing").num, readMetric(r.matched, "swing").den], [two.sw, two.n]);
  const [rest] = await db.query(`${w} AND a <> 'FF'`);
  assert.deepEqual([readMetric(r.other, "swing").num, readMetric(r.other, "swing").den], [rest.sw, rest.n], "first pitches must not leak into the comparison");
  const three = await analyzeSequence(run, [{ pitchGroups: ["Fastball"] }, { pitchTypes: ["FF"] }, { pitchTypes: ["SL"] }], scope);
  const [x] = await db.query(`${w} AND a = 'FF' AND aa IN ('FF','SI','FC')`);
  assert.equal(readMetric(three.matched, "pitches").den, x.n);
  assert.equal(r.pitchUids.length, two.n);
  for (const a of Object.values(r.adjusted)) assert.ok(a!.coverage >= 0.7 && a!.value >= 0 && a!.value <= 1);
  await assert.rejects(analyzeSequence(run, [{}], scope));
  const b = new Binder();
  const common = await db.query(commonSequencesSql(scope, 2, ["pitches", "swing"], b), b.params);
  const row = common.find((c) => c.seq === "FF → SL")!;
  assert.equal(readMetric(row, "swing").den, two.n);
});

test("rolling windows equal a direct sum of the same plate appearances", async () => {
  const rows = await perPa({ batters: ["Tidwell, Jace"] });
  const done = rows.filter((r) => r.done);
  for (const m of ["chase", "k", "ops"] as MetricId[]) {
    const pts = rolling(rows, m, 50);
    assert.equal(pts.length, done.length - 49);
    for (const p of [pts[0], pts[40], pts.at(-1)!]) assert.equal(frac(p.value), frac(readMetric(sumRows(done.slice(p.at - 50, p.at), [m]), m)), `${m} at ${p.at}`);
  }
  assert.deepEqual(rolling(rows.slice(0, 30), "chase", 50), [], "no partial windows");
  const games = toGames(rows, TREND_METRICS);
  assert.equal(games.length, new Set(rows.map((r) => r.g)).size);
  assert.equal(frac(readMetric(sumRows(games, ["k"]), "k")), frac(readMetric(sumRows(rows, ["k"]), "k")));
});

test("period cuts never share a plate appearance, and only clear changes are described", async () => {
  const rows = await perPa({ batters: ["Mercer, Cole"] });
  const s = cutRows(rows, { kind: "recent", n: 50 });
  const ids = new Set(s.a.map((r) => r.pa_uid));
  assert.ok(s.b.every((r) => !ids.has(r.pa_uid)));
  assert.deepEqual([s.a.filter((r) => r.done).length, s.b.filter((r) => r.done).length], [50, 50]);
  const h = cutRows(rows, { kind: "halves" });
  assert.equal(h.a.length + h.b.length, rows.length);
  const cs = changes(s);
  for (const c of cs) if (c.clear) assert.ok(c.interval && (c.interval.lo > 0 || c.interval.hi < 0));
  if (!cs.some((c) => c.clear)) assert.match(describeChanges(cs, s).join(" "), /No rate moved/);
  assert.ok(!/last 50 pa\b/.test(describeChanges(cs, s).join(" ")));
});

test("percentiles: best is 100, small samples and small groups are withheld with a reason", async () => {
  const rows = await roster();
  const chase = rows.filter((r) => r.overall_pa >= 50).map((r) => ({ h: r.batter_name, v: readMetric(r, "chase").value! })).sort((a, b) => a.v - b.v);
  assert.equal(percentile(rows, chase[0].h, "chase", 50).pct, 100);
  assert.equal(percentile(rows, chase.at(-1)!.h, "chase", 50).pct, 0);
  assert.match(percentile(rows, chase[0].h, "chase", 100000).reason!, /Under/);
  const few = percentile(rows.slice(0, 5), rows[0].batter_name, "chase", 50);
  assert.ok(few.pct === null && /Only 5/.test(few.reason!));
  assert.equal(percentile(rows, "Nobody, Real", "chase", 50).pct, null);
});

test("descriptors need their stated rule, and similar hitters are symmetric", async () => {
  const rows = await roster();
  const t = await db.query(traitSql(whereSql(base)));
  const all = rows.flatMap((r) => describeHitter(rows, t, r.batter_name, 50));
  assert.ok(all.length > 0);
  assert.deepEqual(describeHitter(rows, t, rows[0].batter_name, 100000), []);
  const a = similarHitters(rows, rows[0].batter_name, 50);
  const back = similarHitters(rows, a.list[0].hitter, 50).list.find((x) => x.hitter === rows[0].batter_name)!;
  assert.ok(Math.abs(back.distance - a.list[0].distance) < 1e-9);
  assert.equal(similarHitters(rows.slice(0, 3), rows[0].batter_name, 50).list.length, 0);
});

test("count-adjusted comparison standardizes to his own counts, and is withheld when too little matches", () => {
  const row = (n: number, d: number) => ({ swing_n: n, swing_d: d });
  const r = mixAdjusted([{ me: row(10, 20), mates: row(20, 100) }, { me: row(40, 80), mates: row(60, 100) }], "swing")!;
  assert.equal(r.value, 0.5);
  assert.ok(Math.abs(r.expected - (20 * 0.2 + 80 * 0.6) / 100) < 1e-12);
  assert.equal(mixAdjusted([{ me: row(10, 50), mates: row(1, 5) }, { me: row(10, 50), mates: row(50, 100) }], "swing"), null);
});

test("roster CSV: fractions reproduce the rate, situational columns match a direct query, names cannot run as formulas", async () => {
  const rows = await roster();
  const sit = situationalIndex(await db.query(situationalSql(whereSql(base))));
  const cols = [...new Set(PRESETS.flatMap((p) => p.cols))].map((k) => column(k)!);
  assert.ok(cols.every(Boolean));
  const c = cols.find((x) => x.situation === "vsL") ?? cols.find((x) => x.situation)!;
  const v = sit(rows[0].batter_name, c)!;
  assert.ok(v.den > 0 && v.den < readMetric(rows[0], c.metric).den);
  const csv = rosterCsv([{ ...rows[0], batter_name: "=HYPERLINK(1)" }], [column("chase")!], (r, k) => readMetric(r, k.metric), "Alabama, all data");
  const [head, line] = csv.split("\n");
  assert.ok(head.includes("numerator") && line.startsWith("'=HYPERLINK") && line.includes("Alabama, all data"));
  const cells = line.split(",");
  assert.equal(((Number(cells[5]) / Number(cells[6])) * 100).toFixed(1), Number(cells[4]).toFixed(1));
});

test("team insights compare like with like and survive the filters", async () => {
  const f = globalToFilter(DEFAULT_FILTERS, ctx);
  const cmp = changeComparison(DEFAULT_FILTERS, ctx, f, "All data")!;
  assert.deepEqual([cmp.curLabel, cmp.prevLabel], ["Spring 2026", "Fall 2025"]);
  const [screen, cur, prev] = await Promise.all([roster(f), roster(cmp.cur), roster(cmp.prev)]);
  const n = (rows: RosterRow[]) => readMetric(sumRows(rows, ["pitches"]), "pitches").den;
  assert.equal(n(cur) + n(prev), n(screen));
  for (const i of teamInsights(screen, cur, prev, cmp, 50)) {
    const src = i.scope === "current" ? cur : screen;
    const want = i.hitter ? readMetric(src.find((r) => r.batter_name === i.hitter), i.metric) : readMetric(sumRows(src, [i.metric]), i.metric);
    assert.equal(frac(i.value), frac(want), i.headline);
  }
});

test("reports use the profile's numbers, cite evidence, and never pad a thin sample", async () => {
  const rows = await roster();
  const traits = await db.query(traitSql(whereSql(base)));
  const { findings } = await runScan((sql) => db.query(sql), { where: whereSql(base), minN: 5 });
  for (const r of rows) {
    const h = r.batter_name;
    const sides = cutRows(await perPa({ batters: [h] }), { kind: "recent", n: 50 });
    const rep = buildReport({ hitter: h, roster: rows, minPA: 50, traits: describeHitter(rows, traits, h, 50), findings, changes: changes(sides), sides });
    assert.ok(rep.summary.includes(`(${frac(readMetric(r, "chase"))})`), rep.summary);
    const items = [...rep.strengths, ...rep.development, ...rep.counts, ...rep.sequences, ...rep.twoStrike, ...rep.video];
    for (const i of items) assert.ok(i.observed && /\d/.test(i.evidence) && !/undefined|NaN|null|because|will /.test(`${i.observed} ${i.evidence} ${i.review}`), JSON.stringify(i));
    for (const i of items) if (i.finding) assert.equal(i.finding.hitter, h);
    const good = new Set(rep.strengths.map((x) => x.key));
    assert.ok(rep.development.every((x) => !good.has(x.key)), "one statistic cannot be both a strength and a weakness");
  }
  const thin = buildReport({ hitter: rows[0].batter_name, roster: rows, minPA: 100000, traits: [], findings: [], changes: null, sides: null });
  assert.deepEqual([thin.strengths, thin.development, thin.counts, thin.sequences, thin.trends], [[], [], [], [], []]);
});

test("filters survive a save and reload, and a wider sample narrows the interval", () => {
  const g = { ...DEFAULT_FILTERS, pitcherHand: "L" as const, period: { kind: "lastPA" as const, n: 50 }, minPA: 75 };
  assert.deepEqual(parseSavedFilters(JSON.parse(JSON.stringify(g))), g);
  const a = wilson(5, 10)!, b = wilson(50, 100)!;
  assert.ok(b.hi - b.lo < a.hi - a.lo);
});
