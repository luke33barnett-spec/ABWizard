/** Identity, migration, backup, periods, filters, data quality. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dbWith, fixtureRows, pa, toCsv, type PaOpts } from "./helpers";
import { createNodeDb } from "../scripts/node-db";
import { ensureRawTable, getDatasetSummary, ingestCsvFiles, rebuildDerived } from "../src/lib/ingest";
import { addMerge, computePlayerMap, EMPTY_IDENTITY, loadOverlap, loadPlayerSources, markDifferent, nameKey, pairKey, reverseMerge, suggestDuplicates } from "../src/lib/identity";
import { COPY_RAW_OPTS, restoreRawSql } from "../src/lib/sql/schema";
import { buildBackup, readBackup } from "../src/lib/backup";
import { EMPTY_USER_DATA, parseUserData } from "../src/lib/userdata";
import { DEFAULT_FILTERS, globalToFilter, parseSavedFilters, periodFilter, previousPeriod, seasonsFrom } from "../src/lib/periods";
import { Binder, describeFilter, whereBound, whereSql } from "../src/lib/stats/filters";
import { loadGameOverlaps, loadQuality } from "../src/lib/quality";
import { metricCols, readMetric } from "../src/lib/stats/registry";

const swingAt = (batter: string, paNo: number, extra: Partial<PaOpts> = {}) => pa({ batter, pa: paNo, ...extra }, [{ c: "C" }, { c: "X", ev: 96, res: "Single" }]);
const players = async (db: Awaited<ReturnType<typeof createNodeDb>>) => (await db.query<{ n: string }>("SELECT DISTINCT batter_name AS n FROM enriched_pitches ORDER BY 1")).map((r) => r.n);

test("case, spacing and punctuation variants join automatically; typos and nicknames never do", async () => {
  const { db } = await dbWith([...swingAt("Marsh, Joseph", 1), ...swingAt("MARSH,  joseph", 2), ...swingAt("Marsh, Joe", 3), ...swingAt("Marrsh, Joseph", 4)]);
  assert.deepEqual(await players(db), ["Marrsh, Joseph", "Marsh, Joe", "Marsh, Joseph"]);
  db.close();
});

test("suggestions explain themselves and cover typo, nickname and short-form pairs", async () => {
  const { db } = await dbWith([
    ...swingAt("Plum, Will", 1), ...swingAt("Plum, Willl", 1, { game: "g2" }),
    ...swingAt("Marsh, Joseph", 2), ...swingAt("Marsh, Joe", 2, { game: "g2" }),
    ...swingAt("Hale, Zackary", 3), ...swingAt("Hale, Zack", 3, { game: "g2" }),
    ...swingAt("Dunn, Logan", 4), ...swingAt("Dunn, Logen", 4, { game: "g2" }),
    ...swingAt("Dunn, Marcus", 5),
    ...swingAt("Hale, Zack", 6, { team: "OTHER" }),
  ]);
  const src = await loadPlayerSources(db);
  const s = suggestDuplicates(src, EMPTY_IDENTITY, await loadOverlap(db, src));
  assert.equal(s.length, 4);
  assert.ok(s.every((x) => x.reasons.length > 0));
  assert.ok(!s.some((x) => x.a.team !== x.b.team), "different teams are never paired");
  const state = markDifferent(EMPTY_IDENTITY, s[0].key);
  assert.equal(suggestDuplicates(src, state).length, 3);
  db.close();
});

test("batting in the same game in separate PAs is a caution; sharing one PA is evidence", async () => {
  const { db } = await dbWith([
    ...swingAt("Marsh, Joseph", 1), ...swingAt("Marsh, Joe", 2),
    ...pa({ batter: "Plum, Will", pa: 3 }, [{ c: "C" }, { c: "C" }]), ...pa({ batter: "Plum, Willl", pa: 3 }, [{ c: "X", res: "Single", ev: 96, no: 3, count: [0, 2] }]),
  ]);
  const src = await loadPlayerSources(db);
  const s = suggestDuplicates(src, EMPTY_IDENTITY, await loadOverlap(db, src));
  const joe = s.find((x) => x.a.name.startsWith("Marsh"))!;
  const will = s.find((x) => x.a.name.startsWith("Plum"))!;
  assert.equal(joe.confidence, "Weak");
  assert.ok(joe.cautions.some((c) => /same game/.test(c)));
  assert.equal(will.confidence, "Strong");
  db.close();
});

test("merge combines statistics and repairs a split PA; undo restores exactly; source names are kept", async () => {
  const rows = [
    ...swingAt("Plum, Will", 1),
    // One PA whose name is misspelled from the third pitch on.
    ...pa({ batter: "Plum, Will", pa: 2 }, [{ c: "C" }, { c: "F" }]), ...pa({ batter: "Plum, Willl", pa: 2 }, [{ c: "W", no: 3, count: [0, 2] }]).map((r) => ({ ...r, KorBB: "Strikeout" })),
  ];
  const { db } = await dbWith(rows);
  const stat = async () => {
    const r = await db.query(`SELECT batter_name, ${metricCols(["pa", "k", "swing"])} FROM enriched_pitches GROUP BY 1 ORDER BY 1`);
    return r.map((x) => [x.batter_name, readMetric(x, "pa").den, readMetric(x, "k").num, readMetric(x, "swing").den]);
  };
  const before = await stat();
  assert.deepEqual(before, [["Plum, Will", 1, 0, 4], ["Plum, Willl", 1, 1, 1]]);
  let state = addMerge(EMPTY_IDENTITY, "Plum, Will", [{ name: "Plum, Will", team: "ALA_CRI" }, { name: "Plum, Willl", team: "ALA_CRI" }]);
  await rebuildDerived(db, state);
  assert.deepEqual(await stat(), [["Plum, Will", 2, 1, 5]]);
  const [seq] = await db.query<{ n: number; c: string }>("SELECT max(pa_pitch_count) AS n, max(batter_source_name) AS c FROM enriched_pitches WHERE pa_of_inning = 2");
  assert.equal(Number(seq.n), 3);
  assert.equal(seq.c, "Plum, Willl", "original spelling preserved");
  state = reverseMerge(state, state.merges[0].id);
  await rebuildDerived(db, state);
  assert.deepEqual(await stat(), before);
  assert.equal(state.merges.length, 1, "history is kept");
  db.close();
});

test("the same name on two teams stays two players and ours keeps the plain name", () => {
  const base = { pitches: 10, pas: 3, games: 1, sides: ["R"], ids: [], first: null, last: null };
  const m = computePlayerMap([{ name: "Hale, Zack", team: "ALA_CRI", ...base }, { name: "Hale, Zack", team: "OTHER", ...base }], EMPTY_IDENTITY);
  assert.deepEqual(m.map((x) => x.canonicalName).sort(), ["Hale, Zack", "Hale, Zack (OTHER)"]);
  assert.equal(new Set(m.map((x) => x.playerId)).size, 2);
  assert.equal(nameKey("O'Neil-Smith,  José Jr."), "oneilsmith|jose jr");
  assert.equal(pairKey({ name: "A, B", team: "x" }, { name: "C, D", team: "x" }), pairKey({ name: "C, D", team: "x" }, { name: "A, B", team: "x" }));
});

// The exact column list the v1 app saved, so this keeps testing the real old layout.
const V1_COLS = "pitch_uid,source_file,source_format,row_idx,game_id,game_date,pitch_no,pitcher_name,pitcher_id,pitcher_throws,pitcher_team,batter_name,batter_id,batter_side,batter_team,inning,top_bottom,pa_of_inning,pitch_of_pa,balls,strikes,outs,on_1b,on_2b,on_3b,pitch_type,pitch_type_raw,pitch_call,pitch_call_raw,event_result,pa_result_hint,hit_type,rel_speed,spin_rate,induced_vert_break,horz_break,plate_loc_side,plate_loc_height,exit_speed,launch_angle,distance,bearing,video_url,ingest_seq".split(",");
async function roundTrip(select: string) {
  const { db } = await dbWith(fixtureRows());
  const f = join(mkdtempSync(join(tmpdir(), "abw-")), "s.csv");
  await db.exec(`COPY (${select}) TO '${f}' ${COPY_RAW_OPTS}`);
  const text = readFileSync(f, "utf8");
  const to = await createNodeDb();
  await ensureRawTable(to);
  await to.exec(restoreRawSql(f, text.slice(0, text.indexOf("\n"))));
  await rebuildDerived(to);
  const q = `SELECT ${metricCols(["pitches", "pa", "ops", "chase", "hard_hit", "whiff"])} FROM enriched_pitches`;
  const res = [await db.query(q), await to.query(q)];
  db.close();
  to.close();
  return res;
}
test("a dataset saved by the v1 app restores with identical statistics", async () => {
  const [a, b] = await roundTrip(`SELECT ${V1_COLS.join(", ")} FROM pitches_raw`);
  assert.deepEqual(b, a);
});
test("a v2 snapshot round-trips, and one from a newer app with extra columns still loads", async () => {
  const [a, b] = await roundTrip("SELECT * FROM pitches_raw");
  assert.deepEqual(b, a);
  const [c, d] = await roundTrip("SELECT *, 'x' AS some_future_column FROM pitches_raw");
  assert.deepEqual(d, c);
});
test("a file that is not a snapshot is refused before anything is dropped", () => {
  assert.throws(() => restoreRawSql("x.csv", "Name,Team"), /not an ABWizard/);
});

test("backup file round-trips data and user settings, and rejects other files", async () => {
  const ud = { ...EMPTY_USER_DATA, favorites: ["Doe, Alex"], periods: [{ id: "1", name: "Opening weekend", from: "2026-02-13", to: "2026-02-15" }], identity: addMerge(EMPTY_IDENTITY, "A, B", [{ name: "A, B", team: "T" }, { name: "A, Bb", team: "T" }]) };
  const csv = new TextEncoder().encode("pitch_uid,batter_name\n1,\"Doe, Alex\"\n");
  const blob = await buildBackup({ createdAt: "2026-01-01T00:00:00Z", pitches: 1, reports: [], userData: ud, csv });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const back = await readBackup(bytes);
  assert.deepEqual(back.userData, ud);
  assert.deepEqual(new Uint8Array(back.csv), csv);
  await assert.rejects(readBackup(new TextEncoder().encode("Date,Batter\n1,2")), /not an ABWizard backup/);
  await assert.rejects(readBackup(bytes.slice(0, 40)), /damaged/);
});
test("damaged user data degrades to defaults instead of failing", () => {
  assert.deepEqual(parseUserData(null), EMPTY_USER_DATA);
  assert.deepEqual(parseUserData({ favorites: [1, "Doe, Alex"], periods: [{ id: "x" }], identity: { merges: ["no"] } }).favorites, ["Doe, Alex"]);
});

test("seasons come from the dates in the data", () => {
  const s = seasonsFrom([{ game_date: "2025-10-04" }, { game_date: "2026-02-14" }, { game_date: "2026-05-01" }, { game_date: "2026-09-20" }, { game_date: null }]);
  assert.deepEqual(s.map((x) => [x.label, x.games]), [["Fall 2025", 1], ["Spring 2026", 2], ["Fall 2026", 1]]);
  assert.deepEqual(periodFilter({ kind: "season", id: "2026-spring" }, s, []), { dateFrom: "2026-01-01", dateTo: "2026-07-31" });
  assert.equal(previousPeriod({ kind: "season", id: "2026-spring" }, s)!.label, "Fall 2025");
  assert.deepEqual(previousPeriod({ kind: "lastPA", n: 50 }, s)!.filter, { paRange: [51, 100] });
});
test("v1 saved filters are understood; nonsense falls back to defaults", () => {
  assert.deepEqual(parseSavedFilters({ team: "ALL", pitcherHand: "L", dateFrom: "2026-02-01", dateTo: null, minN: 8 }), { ...DEFAULT_FILTERS, team: "ALL", pitcherHand: "L", minN: 8, period: { kind: "range", from: "2026-02-01", to: null } });
  assert.deepEqual(parseSavedFilters({ pitch: "T:'; DROP TABLE", pitcherHand: 4 }), DEFAULT_FILTERS);
});

test("last N PA and last N games are per hitter, most recent first, counting completed PAs", async () => {
  const rows = [1, 2, 3, 4].flatMap((d) => [...swingAt("Marsh, Joe", 1, { date: `2026-03-0${d}`, game: `g${d}` }), ...swingAt("Marsh, Joe", 2, { date: `2026-03-0${d}`, game: `g${d}` })]);
  rows.push(...swingAt("Hale, Zack", 3, { date: "2026-02-01", game: "g0" }), ...pa({ batter: "Marsh, Joe", pa: 9, date: "2026-03-04", game: "g4" }, [{ c: "B" }]));
  const { db } = await dbWith(rows);
  const n = async (f: Parameters<typeof whereSql>[0]) => (await db.query<{ b: string; n: number; d: string }>(`SELECT batter_name AS b, count(*) FILTER (WHERE is_pa_terminal_pitch AND pa_is_complete) AS n, CAST(min(game_date) AS VARCHAR) AS d FROM enriched_pitches WHERE ${whereSql(f)} GROUP BY 1 ORDER BY 1`)).map((r) => [r.b, Number(r.n), r.d]);
  assert.deepEqual(await n({ lastPA: 3 }), [["Hale, Zack", 1, "2026-02-01"], ["Marsh, Joe", 3, "2026-03-03"]]);
  assert.deepEqual(await n({ lastGames: 2 }), [["Hale, Zack", 2 - 1, "2026-02-01"], ["Marsh, Joe", 4, "2026-03-03"]]);
  assert.deepEqual(await n({ paRange: [4, 6] }), [["Marsh, Joe", 3, "2026-03-01"]].map((r) => [r[0], 3, "2026-03-02"]));
  db.close();
});

test("filter values are bound or allowlisted, never spliced in", async () => {
  const evil = "x' OR 1=1; DROP TABLE enriched_pitches; --";
  const b = new Binder();
  const sql = whereBound({ batters: [evil], team: evil, veloMin: 92, dateFrom: "2026-01-01" }, b);
  assert.ok(!sql.includes("DROP"));
  assert.deepEqual(b.params, [evil, evil, 92, "2026-01-01"]);
  assert.throws(() => whereSql({ pitchTypes: ["FF') OR TRUE --" as never] }), /Unknown pitch type/);
  assert.throws(() => whereSql({ dateFrom: "2026-01-01' OR TRUE" }), /Invalid date/);
  assert.throws(() => whereSql({ veloMin: NaN }), /Invalid number/);
  const { db } = await dbWith(fixtureRows());
  const [r] = await db.query<{ n: number }>(`SELECT count(*) AS n FROM enriched_pitches WHERE ${sql}`, b.params);
  assert.equal(Number(r.n), 0);
  const [r2] = await db.query<{ n: number }>(`SELECT count(*) AS n FROM enriched_pitches WHERE ${whereSql({ batters: [evil] })}`);
  assert.equal(Number(r2.n), 0);
  db.close();
});
test("every filter field produces SQL that runs, and has a label", async () => {
  const { db } = await dbWith(fixtureRows());
  const f: Parameters<typeof whereSql>[0] = {
    team: "ALA_CRI", batters: ["Doe, Alex"], excludeBatters: ["X"], pitcherHand: "R", batterSide: "R", pitchTypes: ["FF"], pitchGroups: ["Breaking"], counts: ["0-0"], buckets: ["Even"], twoStrikes: false,
    attackZones: ["Heart"], inZone: true, vertical: ["Middle"], horizontal: ["Middle"], beyond: ["below"], zoneCells: [5], veloMin: 80, veloMax: 99, dateFrom: "2026-01-01", dateTo: "2026-12-31", gameIds: ["g"], excludeGameIds: ["h"],
    lastPA: 50, lastGames: 5, paRange: [1, 9], gameRange: [1, 9], risp: true, outs: 0, swing: true, calls: ["FoulBall"], hardHit: true, terminal: true, paResults: ["Single"], kLooking: true,
    prev: { pitchTypes: ["SL"], pitchGroups: ["Fastball"], vertical: ["Up"], horizontal: ["In"], swing: true, calls: ["FoulBall"] },
  };
  for (const k of Object.keys(f) as (keyof typeof f)[]) {
    await db.query(`SELECT count(*) FROM enriched_pitches WHERE ${whereSql({ [k]: f[k] })}`);
    if (!["team", "batters", "excludeBatters", "zoneCells", "excludeGameIds", "terminal"].includes(k)) assert.equal(describeFilter({ [k]: f[k] }).length, 1, k);
  }
  db.close();
});
test("game categories limit to tagged games and an empty category matches nothing", () => {
  const ctx = { seasons: [], customPeriods: [], gameTags: { g1: "Scrimmage" }, gameIds: ["g1", "g2"] };
  assert.deepEqual(globalToFilter({ ...DEFAULT_FILTERS, categories: ["Scrimmage"] }, ctx).gameIds, ["g1"]);
  assert.deepEqual(globalToFilter({ ...DEFAULT_FILTERS, categories: [""] }, ctx).gameIds, ["g2"]);
  assert.equal(whereSql({ gameIds: [] }), "FALSE");
});

test("data quality counts each problem once", async () => {
  const { db } = await dbWith(fixtureRows());
  const q = await loadQuality(db);
  assert.deepEqual([q.pitches, q.pas, q.incomplete_pas, q.no_first_pitch, q.no_location, q.no_ev, q.bunts_in_play, q.no_result, q.no_decision, q.duplicates], [29, 14, 1, 1, 1, 1, 1, 1, 1, 0]);
  const s = await getDatasetSummary(db, "ALA_CRI");
  assert.deepEqual([s!.pas, s!.completePas, s!.games, s!.gameList[0].intrasquad], [14, 13, 1, false]);
  db.close();
});
test("one game exported under two IDs is reported; a doubleheader is not", async () => {
  const day = fixtureRows();
  const copy = day.map((r) => ({ ...r, GameID: "other-id", PitchUID: `${r.PitchUID}-c` }));
  const { db } = await dbWith([...day, ...copy]);
  const o = await loadGameOverlaps(db);
  assert.equal(o.length, 1);
  const g2 = swingAt("Doe, Alex", 1, { game: "g2", pitcher: "Else, Someone" });
  const { db: d2 } = await dbWith([...day, ...g2]);
  assert.equal((await loadGameOverlaps(d2)).length, 0);
  db.close();
  d2.close();
});

test("malformed and unusable CSVs are reported per file and do not stop the others", async () => {
  const db = await createNodeDb();
  const res = await ingestCsvFiles(db, [
    { name: "empty.csv", text: "" }, { name: "wrong.csv", text: "Name,Avg\nA,1" }, { name: "ragged.csv", text: toCsv(swingAt("Doe, Alex", 1)) + '\n1,2,"unterminated' }, { name: "good.csv", text: toCsv(swingAt("Roe, Sam", 2)) },
  ]);
  assert.match(res.files[0].error!, /no data rows/);
  assert.match(res.files[1].error!, /batter name.*pitch call/);
  assert.equal(res.files[2].mappedRows, 2);
  assert.equal(res.files[3].mappedRows, 2);
  assert.equal(res.files[3].error, undefined);
  writeFileSync(join(mkdtempSync(join(tmpdir(), "abw-")), "x"), "");
  db.close();
});
