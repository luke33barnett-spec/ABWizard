/** Ask ABWizard: understanding, answers checked against separately written SQL, follow-ups, refusals, and safety. */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createNodeDb } from "../scripts/node-db";
import { answerQuestion, validateQuery, type Answer, type AskContext } from "../src/lib/ask/engine";
import { parseQuestion } from "../src/lib/ask/parse";
import type { AskEnv, AskQuery } from "../src/lib/ask/types";
import { getDatasetSummary, ingestCsvFiles } from "../src/lib/ingest";
import { generateDemoFiles } from "../src/lib/mock-data";
import { seasonsFrom } from "../src/lib/periods";
import type { MetricValue } from "../src/lib/stats/registry";

const E = (name: string, aliases: string[] = [], pas = 100, ours = true) => ({ name, aliases, ours, pas });
const ENV: AskEnv = {
  players: [E("Tidwell, Jace"), E("Mercer, Cole"), E("Ruffin, Dax"), E("Okafor, Miles", ["Okafor, Myles"]), E("Bledsoe, Tanner"), E("Vance, Eli"), E("Johnson, Mark"), E("Johnson, Trey"), E("Hall, Chase")],
  selected: "Vance, Eli",
  seasons: seasonsFrom([{ game_date: "2025-10-04" }, { game_date: "2026-02-14" }]),
  customPeriods: [{ name: "Conference play", from: "2026-03-13", to: "2026-05-16" }],
  minDate: "2025-10-01", maxDate: "2026-05-17",
};
const parse = (q: string, previous?: AskQuery | null, env = ENV) => {
  const r = parseQuestion(q, env, { previous });
  assert.equal(r.status, "ok", `${q} → ${r.status === "ok" ? "" : r.prompt}`);
  return (r as Extract<typeof r, { status: "ok" }>).query;
};
type Want = Partial<Omit<AskQuery, "filter">> & { filter?: AskQuery["filter"] };
const check = (q: string, want: Want, got = parse(q)) => {
  for (const [k, v] of Object.entries(want)) assert.deepEqual(got[k as keyof AskQuery], v, `${q} → ${k}: ${JSON.stringify(got[k as keyof AskQuery])}`);
};

/** The 20 questions in the specification (with fictional players), each with other ways to ask it. */
const SPEC: [Want, string[]][] = [
  [{ intent: "leaderboard", metrics: ["chase"], sort: "ascending", minimumOverallPA: 100, filter: {} }, ["Who has the lowest chase rate on the team with at least 100 PA?", "lowest chase rate, min 100 PA", "Which hitter chases the least with a minimum of 100 plate appearances?"]],
  [{ intent: "vs_team", players: ["Mercer, Cole"], filter: {} }, ["How does Cole Mercer compare to the team in plate discipline?", "Mercer vs the team in swing decisions", "Compare Mercer's plate discipline with the rest of the team"]],
  [{ intent: "stat", metrics: ["whiff"], players: ["Tidwell, Jace"], filter: { pitchTypes: ["SL"] } }, ["What is Jace Tidwell's whiff rate against sliders?", "Tidwell slider whiff%", "How often does Jace swing and miss at sliders?"]],
  [{ intent: "stat", metrics: ["take"], players: ["Ruffin, Dax"], filter: { attackZones: ["Heart"], pitchGroups: ["Fastball"] } }, ["How often does Dax Ruffin take fastballs in the heart of the zone?", "Ruffin take rate on heaters over the heart of the plate", "how often does ruffin take fastballs down the middle of the plate"]],
  [{ intent: "leaderboard", metrics: ["contact"], sort: "descending", filter: { twoStrikes: true } }, ["Who has the highest two-strike contact rate?", "Who makes the most contact with two strikes?", "best contact rate with 2 strikes"]],
  [{ intent: "compare", players: ["Vance, Eli", "Bledsoe, Tanner"], filter: { pitcherHand: "L" } }, ["Compare Eli Vance and Tanner Bledsoe against left-handed pitching.", "Vance vs Bledsoe against lefties", "Vance and Bledsoe vs LHP"]],
  [{ intent: "leaderboard", metrics: ["chase"], sort: "descending", filter: { beyond: ["below"], pitchGroups: ["Breaking"] } }, ["Which hitters chase breaking balls below the zone most often?", "Who chases spin below the zone the most?", "highest chase rate on breaking balls under the zone"]],
  [{ intent: "context", players: ["Okafor, Miles"], filter: { twoStrikes: true } }, ["What happens to Miles Okafor's approach with two strikes?", "How does Okafor change with two strikes?", "how does myles okafor's approach change with 2 strikes"]],
  [{ intent: "improvement", metrics: ["chase"], players: [], window: 50, filter: {} }, ["Which hitters have improved their chase rate over their last 50 plate appearances compared with the previous 50?", "Who has improved their chase rate the most over the last 50 PA?", "which hitters are getting better at not chasing over their last 50 at-bats"]],
  [{ intent: "leaderboard", metrics: ["swing"], sort: "descending", filter: { counts: ["3-1"] } }, ["Who swings most frequently in 3-1 counts?", "highest swing rate 3-1", "Which hitter swings the most on 3-1?"]],
  [{ intent: "stat", metrics: ["whiff"], players: [], filter: { veloOver: 94, pitchGroups: ["Fastball"] } }, ["What is Alabama's whiff rate on fastballs above 94 mph?", "team whiff rate on fastballs over 94", "How often do we swing and miss at heaters harder than 94 mph?"]],
  [{ intent: "sequence", metrics: ["whiff"], players: ["Tidwell, Jace"], sequenceLength: 2 }, ["What sequences produce the most whiffs for Jace Tidwell?", "Which pitch combos get the most swings and misses from Tidwell?", "What two-pitch sequence makes Tidwell whiff the most?"]],
  [{ intent: "search", searchUnit: "pa", players: [], filter: { pitchGroups: ["Fastball"], kLooking: true, terminal: true } }, ["Show me every plate appearance in which a hitter struck out looking on a fastball.", "List all PAs that ended in a strikeout looking on fastballs", "show every PA with a backwards K on a heater"]],
  [{ intent: "strengths", players: ["Vance, Eli"], splitBy: "pitchType" }, ["What are this hitter's strongest and weakest pitch types?", "Which pitches does this hitter struggle with?", "What pitch types is he best and worst against?"]],
  [{ intent: "combo", combo: [{ metric: "hard_hit", want: "high" }, { metric: "contact", want: "low" }] }, ["Which hitters have high hard-hit rates but low contact rates?", "Who has a high hard-hit rate and a low contact rate?", "hitters with high hard hit rate but low contact"]],
  [{ intent: "periods", players: [] }, ["Compare fall 2025 to spring 2026.", "fall vs spring", "How did the team do in fall 2025 versus spring 2026?"]],
  [{ intent: "leaderboard", metrics: ["swing"], sort: "descending", filter: { counts: ["0-0"], inZone: true } }, ["Which hitters are most aggressive on first-pitch strikes?", "Who swings the most at first pitch strikes?", "highest swing rate on 0-0 in the zone"]],
  [{ intent: "leaderboard", metrics: ["freeze"], sort: "descending", filter: { twoStrikes: true } }, ["Who freezes most frequently on two-strike pitches in the zone?", "Who takes the most two-strike pitches in the zone?", "highest freeze rate with two strikes"]],
  [{ intent: "definition", metrics: ["freeze", "chase"] }, ["What is the difference between freeze rate and chase rate?", "How is freeze rate different from chase rate?", "difference between freeze and chase"]],
  [{ intent: "summary", players: ["Vance, Eli"] }, ["Generate a scouting report for the selected hitter.", "Scouting report on this hitter", "Give me a report on Eli Vance"]],
];
describe("the 20 example questions and other ways to ask them", () => {
  for (const [want, qs] of SPEC) for (const q of qs) test(q, () => check(q, want));
});

const MORE: [string, Want][] = [
  ["What pitch makes Jace freeze up the most in two strike counts", { intent: "split", splitBy: "pitchType", metrics: ["freeze"], players: ["Tidwell, Jace"], sort: "descending", filter: { twoStrikes: true } }],
  ["who fishes the most on spin low and away with 2 strikes", { intent: "leaderboard", metrics: ["chase"], filter: { twoStrikes: true, vertical: ["Down"], horizontal: ["Away"], pitchGroups: ["Breaking"] } }],
  ["heaters up: how often does Mercer swing and miss", { intent: "stat", metrics: ["whiff"], filter: { vertical: ["Up"], pitchGroups: ["Fastball"] } }],
  ["Mercer whiff rate on sliders after an elevated fastball", { metrics: ["whiff"], filter: { pitchTypes: ["SL"], prev: { pitchGroups: ["Fastball"], vertical: ["Up"] } } }],
  ["Ruffin ops since March 1", { metrics: ["ops"], filter: { dateFrom: "2026-03-01" } }],
  ["Ruffin ops in October", { metrics: ["ops"], filter: { dateFrom: "2025-10-01", dateTo: "2025-10-31" } }],
  ["Ruffin ops between 3/1 and 3/15", { filter: { dateFrom: "2026-03-01", dateTo: "2026-03-15" } }],
  ["Ruffin ops last 50 PA", { intent: "stat", metrics: ["ops"], filter: { lastPA: 50 } }],
  ["Who has the best OPS vs LHP in the last 10 games?", { intent: "leaderboard", metrics: ["ops"], sort: "descending", filter: { lastGames: 10, pitcherHand: "L" } }],
  ["chase rate for Vance in conference play", { filter: { dateFrom: "2026-03-13", dateTo: "2026-05-16" } }],
  ["Vance's chase rate in fall 2025", { intent: "stat", filter: { dateFrom: "2025-08-01", dateTo: "2025-12-31" } }],
  ["Which count does Okafor freeze the least in?", { intent: "split", splitBy: "count", metrics: ["freeze"], sort: "ascending" }],
  ["Where does Mercer chase the most?", { intent: "split", splitBy: "location", metrics: ["chase"] }],
  ["Vance vs righties and lefties", { intent: "split", splitBy: "hand", filter: {} }],
  ["team whiff rate by pitch type", { intent: "split", splitBy: "pitchType", metrics: ["whiff"], players: [] }],
  ["between 90 and 94 mph fastball whiff rate for Vance", { filter: { veloMin: 90, veloMax: 94, pitchGroups: ["Fastball"] } }],
  ["Who hits the ball hardest?", { intent: "leaderboard", metrics: ["hard_hit"] }],
  ["top 5 in walk rate", { intent: "leaderboard", metrics: ["bb"], limit: 5 }],
  ["worst k rate with minimum 60 plate appearances", { metrics: ["k"], sort: "descending", minimumOverallPA: 60 }],
  ["best k rate", { metrics: ["k"], sort: "ascending" }],
  ["Show me Tidwell's home runs", { intent: "search", players: ["Tidwell, Jace"], filter: { paResults: ["HomeRun"], terminal: true } }],
  ["List all pitches Vance chased on 0-2", { intent: "search", searchUnit: "pitch", filter: { counts: ["0-2"], inZone: false, swing: true } }],
  ["Show me every PA where he saw 3 breaking balls in a row", { intent: "sequence", sequenceLength: 3, players: ["Vance, Eli"] }],
  ["Mercer's trend in chase rate", { intent: "trend", metrics: ["chase"] }],
  ["how often do we swing at the first pitch", { intent: "stat", metrics: ["swing"], players: [], filter: { counts: ["0-0"] } }],
  ["strikeouts with runners in scoring position", { metrics: ["k"], filter: { risp: true } }],
  ["Chase Hall's chase rate", { players: ["Hall, Chase"], metrics: ["chase"] }],
  ["Does Mercer chase sliders?", { players: ["Mercer, Cole"], metrics: ["chase"] }],
  ["What does chase rate mean?", { intent: "definition", metrics: ["chase"] }],
  ["What is the team's chase rate?", { intent: "stat", metrics: ["chase"], players: [] }],
  ["how is OPS calculated", { intent: "definition", metrics: ["ops"] }],
  ["Is Vance getting better at laying off breaking balls?", { intent: "improvement", metrics: ["chase"], players: ["Vance, Eli"], filter: { pitchGroups: ["Breaking"] } }],
];
describe("baseball phrasing", () => {
  for (const [q, want] of MORE) test(q, () => check(q, want));
});

describe("names", () => {
  test("a shared last name asks which hitter, and never picks", () => {
    const r = parseQuestion("What is Johnson's whiff rate?", ENV);
    assert.equal(r.status, "choose_player");
    if (r.status !== "choose_player") return;
    assert.deepEqual(r.options.map((o) => o.label), ["Mark Johnson", "Trey Johnson"]);
    check(r.options[1].question, { players: ["Johnson, Trey"], metrics: ["whiff"] });
  });
  test("an approved alias resolves to the merged player", () => check("Myles Okafor chase rate", { players: ["Okafor, Miles"] }));
  test("last-first order works", () => check("Mercer, Cole chase rate", { players: ["Mercer, Cole"] }));
  test("a small typo is matched and reported", () => {
    const r = parseQuestion("Bledso whiff rate", ENV);
    assert.ok(r.status === "ok" && r.query.players[0] === "Bledsoe, Tanner" && r.notes.some((n) => /Bledso/.test(n)));
  });
  for (const q of ["What is Lebrunn's whiff rate?", "lebrunn whiff rate"]) test(`an unknown name is not answered as the team: ${q}`, () => assert.equal(parseQuestion(q, ENV).status, "clarify"));
  test("“he” without an open hitter asks who", () => assert.equal(parseQuestion("What is his whiff rate?", { ...ENV, selected: null }).status, "clarify"));
});

test("“his” after a team ranking asks who, instead of ranking the team again", () => {
  const q = parse("Who has the lowest chase rate?");
  const r = parseQuestion("What is his launch angle on breaking balls?", { ...ENV, selected: null }, { previous: q });
  assert.equal(r.status, "clarify");
  check("his whiff rate", { intent: "stat", players: ["Vance, Eli"], metrics: ["whiff"], filter: {} }, parse("What is his whiff rate?", q));
});
for (const q of ["What is Lebrunn's whiff rate?", "How about Lebrunn against sliders?", "What about Lebrunn?"]) test(`an unknown name in a follow-up is not answered as the previous hitter: ${q}`, () => {
  assert.equal(parseQuestion(q, ENV, { previous: parse("What is Tidwell's freeze rate?") }).status, "clarify");
});
test("words that were not understood are named in the answer's notes", () => {
  const r = parseQuestion("What is Vance's chase rate purple?", ENV);
  assert.ok(r.status === "ok" && r.notes.some((n) => /did not understand “purple”/.test(n)), JSON.stringify(r));
});

describe("questions the data cannot answer", () => {
  for (const q of ["What will Vance hit next season?", "barrel rate for Vance", "What is Vance's wOBA?", "Who should start tomorrow?", "How does Vance's chase rate compare to the SEC average?", "Vance bat speed", "What is our pitching staff's ERA?"])
    test(q, () => {
      const r = parseQuestion(q, ENV);
      assert.equal(r.status, "unsupported", JSON.stringify(r));
      if (r.status === "unsupported") for (const o of r.options) assert.equal(parseQuestion(o.question, ENV).status, "ok", o.question);
    });
  for (const q of ["hello there", "", "Who struggles with changeups?", "asdf qwer"]) test(`asks instead of guessing: “${q}”`, () => {
    const r = parseQuestion(q, ENV);
    assert.equal(r.status, "clarify");
    if (r.status === "clarify") for (const o of r.options) assert.equal(parseQuestion(o.question, ENV).status, "ok", o.question);
  });
});

test("follow-ups keep the earlier subject, statistic and filters", () => {
  let q = parse("What is Tidwell's chase rate?");
  const step = (text: string, want: Want) => {
    const r = parseQuestion(text, ENV, { previous: q });
    assert.ok(r.status === "ok" && r.followUp, `${text} was not read as a follow-up`);
    if (r.status === "ok") check(text, want, (q = r.query));
  };
  step("What about against sliders?", { players: ["Tidwell, Jace"], metrics: ["chase"], filter: { pitchTypes: ["SL"] } });
  step("Only lefties", { filter: { pitchTypes: ["SL"], pitcherHand: "L" } });
  step("Compare him to Ruffin", { intent: "compare", players: ["Tidwell, Jace", "Ruffin, Dax"], metrics: ["chase"] });
  step("now with two strikes", { intent: "compare", filter: { pitchTypes: ["SL"], pitcherHand: "L", twoStrikes: true } });
  step("what about curveballs", { filter: { pitcherHand: "L", twoStrikes: true, pitchTypes: ["CU"] } });
  step("whiff rate instead", { metrics: ["whiff"], players: ["Tidwell, Jace", "Ruffin, Dax"] });
  step("What about Mercer?", { intent: "stat", players: ["Mercer, Cole"], metrics: ["whiff"] });
  // A complete new question starts over.
  check("Who has the lowest K rate?", { intent: "leaderboard", metrics: ["k"], filter: {}, players: [] }, parse("Who has the lowest K rate?", q));
});

// ---------------------------------------------------------------------------
let db: Awaited<ReturnType<typeof createNodeDb>>;
let ctx: AskContext;
let env: AskEnv;
before(async () => {
  db = await createNodeDb();
  await ingestCsvFiles(db, generateDemoFiles());
  const s = (await getDatasetSummary(db, "ALA_CRI"))!;
  const rows = await db.query("SELECT batter_name AS n, any_value(batter_team) AS t, count(*) FILTER (WHERE is_pa_terminal_pitch AND pa_is_complete) AS pas FROM enriched_pitches GROUP BY 1");
  env = { players: rows.map((r) => ({ name: String(r.n), aliases: [], ours: r.t === "ALA_CRI", pas: Number(r.pas) })), selected: "Vance, Eli", seasons: seasonsFrom(s.gameList), customPeriods: [], minDate: s.minDate, maxDate: s.maxDate };
  ctx = { run: (q, p) => db.query(q, p), base: { team: "ALA_CRI" }, baseLabel: "All data", teamLabel: "Alabama", minPA: 50, minN: 10, teamPlayers: env.players.filter((p) => p.ours).map((p) => p.name) };
});
after(() => db.close());
const answer = async (q: string): Promise<Answer> => answerQuestion(parse(q, null, env), ctx);
const cell = (a: Answer, row: number, key: string) => a.table!.rows[row].cells[key] as MetricValue;

describe("answers match separately written SQL", () => {
  const one = async (sql: string) => (await db.query(sql))[0];
  test("whiffs on sliders", async () => {
    const a = await answer("What is Jace Tidwell's whiff rate against sliders?");
    const r = await one(`SELECT sum(CASE WHEN pitch_call='StrikeSwinging' THEN 1 ELSE 0 END)::INT n, sum(CASE WHEN pitch_call IN ('StrikeSwinging','FoulBall','InPlay') THEN 1 ELSE 0 END)::INT d FROM pitches_raw WHERE batter_name='Tidwell, Jace' AND pitch_type='SL'`);
    assert.deepEqual([cell(a, 0, "whiff").num, cell(a, 0, "whiff").den], [r.n, r.d]);
    assert.ok(a.headline.includes(`(${r.n}/${r.d})`));
  });
  test("strict velocity bound: above 94 excludes 94.0", async () => {
    const a = await answer("What is Alabama's whiff rate on fastballs above 94 mph?");
    const r = await one(`SELECT count(*)::INT d FROM pitches_raw WHERE batter_team='ALA_CRI' AND rel_speed > 94 AND pitch_type IN ('FF','SI','FC') AND pitch_call IN ('StrikeSwinging','FoulBall','InPlay')`);
    assert.equal(cell(a, 0, "whiff").den, r.d);
  });
  test("leaderboard order and qualification", async () => {
    const a = await answer("Who has the lowest chase rate on the team with at least 100 PA?");
    const r = await db.query(`WITH c AS (SELECT batter_name, count(*) FILTER (WHERE pitch_call IN ('StrikeSwinging','FoulBall','InPlay'))::INT n, count(*)::INT d FROM pitches_raw WHERE batter_team='ALA_CRI' AND pitch_call <> 'Unknown' AND (abs(plate_loc_side) > 0.83 OR plate_loc_height NOT BETWEEN 1.5 AND 3.5) GROUP BY 1),
      p AS (SELECT batter_name, count(DISTINCT pa_uid) AS pas FROM enriched_pitches WHERE pa_is_complete GROUP BY 1) SELECT * FROM c JOIN p USING (batter_name) WHERE pas >= 100 ORDER BY n::DOUBLE / d`);
    assert.deepEqual(a.table!.rows.map((x) => x.key), r.map((x) => x.batter_name));
    assert.deepEqual([cell(a, 0, "chase").num, cell(a, 0, "chase").den], [r[0].n, r[0].d]);
  });
  test("a pitch filter does not change who has enough plate appearances", async () => {
    const a = await answer("Who has the highest whiff rate against splitters with at least 100 PA?");
    for (const r of a.table!.rows) assert.ok(Number(r.cells.overall) >= 100);
  });
  test("looking strikeouts on fastballs", async () => {
    const a = await answer("Show me every plate appearance in which a hitter struck out looking on a fastball.");
    const r = await one(`SELECT count(*)::INT n FROM pitches_raw WHERE batter_team='ALA_CRI' AND pitch_call='StrikeCalled' AND strikes=2 AND pitch_type IN ('FF','SI','FC')`);
    assert.ok(a.headline.startsWith(`${r.n} `), a.headline);
  });
  test("last 50 versus previous 50 are full, separate windows", async () => {
    const a = await answer("Has Mercer improved his strikeout rate over his last 50 plate appearances compared with the previous 50?");
    assert.deepEqual([cell(a, 0, "k").den, cell(a, 1, "k").den], [50, 50]);
    const r = await db.query(`SELECT max(CASE WHEN pitch_call IN ('StrikeCalled','StrikeSwinging') AND strikes=2 THEN 1 ELSE 0 END)::INT AS k FROM pitches_raw WHERE batter_name='Mercer, Cole' GROUP BY game_date, game_id, inning, pa_of_inning ORDER BY game_date DESC, game_id DESC, inning DESC, pa_of_inning DESC LIMIT 100`);
    assert.deepEqual([cell(a, 0, "k").num, cell(a, 1, "k").num], [r.slice(0, 50).reduce((s, x) => s + Number(x.k), 0), r.slice(50).reduce((s, x) => s + Number(x.k), 0)]);
  });
  test("sequence counts", async () => {
    const a = await answer("What sequences produce the most whiffs for Jace Tidwell?");
    const [x, y] = a.table!.rows[0].key.split(" → ");
    const r = await one(`WITH s AS (SELECT *, lag(pitch_type) OVER w AS pt, lag(pitch_of_pa) OVER w AS pn FROM pitches_raw WHERE batter_name='Tidwell, Jace' WINDOW w AS (PARTITION BY game_id, inning, top_bottom, pa_of_inning ORDER BY pitch_of_pa)) SELECT count(*) FILTER (WHERE pitch_call='StrikeSwinging')::INT n FROM s WHERE pt='${x}' AND pitch_type='${y}' AND pn = pitch_of_pa - 1`);
    assert.equal(cell(a, 0, "whiff").num, r.n);
  });
  test("fall and spring split the data without overlap", async () => {
    const a = await answer("Compare fall 2025 to spring 2026.");
    const all = await answer("What is the team's K rate?");
    assert.equal(cell(a, 0, "k").num + cell(a, 1, "k").num, cell(all, 0, "k").num);
    assert.ok(cell(a, 0, "k").den > 0 && cell(a, 1, "k").den > 0);
  });
});

test("every supported question runs, reads cleanly, and its drill-down has pitches", async () => {
  const names = new Set(env.players.map((p) => p.name));
  for (const q of [...SPEC.flatMap(([, qs]) => qs), ...MORE.map(([q]) => q)]) {
    const r = parseQuestion(q.replace("conference play", "April").replace("Chase Hall", "Eli Vance").replace("Myles", "Miles").replace("myles", "miles"), env);
    assert.equal(r.status, "ok", q);
    if (r.status !== "ok") continue;
    assert.ok(r.query.players.every((p) => names.has(p)));
    const a = await answerQuestion(r.query, ctx);
    const text = [a.headline, ...a.sentences, ...a.notes, ...a.warnings].join("\n");
    assert.ok(a.headline.length > 10 && !/undefined|NaN|null|Infinity|\s{2}|\(\)|\.\.|\bstatistically\b/.test(text), `${q}\n${text}`);
    assert.deepEqual(await answerQuestion(r.query, ctx).then((b) => b.headline), a.headline, "same question, same answer");
    if (a.match) assert.ok(Number((await db.query(`SELECT count(*) AS n FROM enriched_pitches WHERE ${a.match.where}`))[0].n) > 0, q);
    for (const row of a.table?.rows ?? []) if (row.drill) await db.query(`SELECT 1 FROM enriched_pitches WHERE ${row.drill} LIMIT 1`);
    for (const s of a.suggestions) assert.equal(parseQuestion(s, env, { previous: r.query }).status, "ok", `${q} suggests “${s}”`);
  }
});

test("the filter bar applies, and the question's own filter wins", async () => {
  const a = await answerQuestion(parse("Tidwell whiff rate vs RHP", null, env), { ...ctx, base: { team: "ALA_CRI", pitcherHand: "L", dateFrom: "2026-01-01" } });
  assert.deepEqual(a.filters.map((f) => [f.key, f.source]), [["pitcherHand", "question"], ["dateFrom", "filter bar"]].concat([["team", "filter bar"]]).filter(([k]) => a.filters.some((f) => f.key === k)));
  const r = await db.query(`SELECT count(*)::INT AS d FROM enriched_pitches WHERE batter_name='Tidwell, Jace' AND is_swing AND pitcher_throws='R' AND game_date >= DATE '2026-01-01'`);
  assert.equal(cell(a, 0, "whiff").den, r[0].d);
});

test("no question text reaches SQL, and unknown fields are rejected", async () => {
  const evil = "Tidwell chase rate'; DROP TABLE enriched_pitches; --";
  const r = parseQuestion(evil, env);
  if (r.status === "ok") {
    const a = await answerQuestion(r.query, ctx);
    for (const c of a.calculations) assert.ok(!/drop/i.test(c.sql) && !c.params.some((p) => /drop/i.test(String(p))));
  }
  assert.ok(Number((await db.query("SELECT count(*) AS n FROM enriched_pitches"))[0].n) > 0);
  const base: AskQuery = { intent: "stat", metrics: ["chase"], players: [], filter: {} };
  assert.throws(() => validateQuery({ ...base, metrics: ["1; DROP TABLE x" as never] }));
  assert.throws(() => validateQuery({ ...base, splitBy: "batter_name" as never }));
  await assert.rejects(answerQuestion({ ...base, filter: { pitchTypes: ["x' OR 1=1"] as never } }, ctx));
  const a = await answerQuestion({ ...base, players: ["O'Neil, Pat'; DROP TABLE x"] }, ctx);
  assert.match(a.headline, /No matching pitches/);
});
