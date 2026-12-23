/**
 * Runs an AskQuery: validates it, builds parameterized SQL from the registry
 * and filter layer, executes it locally, and turns rows into an answer using
 * fixed sentence templates. The same query always gives the same answer.
 */
import { displayName, fmtDate, lastName, PITCH_TYPE_NAME } from "@/lib/baseball";
import type { Row } from "@/lib/ingest";
import { commonSequencesSql } from "@/lib/sequence";
import { Binder, describeFilter, overallScope, whereBound, whereSql, type PitchFilter } from "@/lib/stats/filters";
import { diffInterval, wilson } from "@/lib/stats/math";
import { enough, evaluate, fmtDiff, fmtMetric, fmtValue, isMetricId, METRICS, metricCols, readMetric, sumRows, type MetricId, type MetricValue } from "@/lib/stats/registry";
import { perPaSql, rolling } from "@/lib/stats/rolling";
import type { AskQuery, SplitBy } from "@/lib/ask/types";
import { refineFilter } from "@/lib/ask/parse";

export interface AskContext {
  run: (sql: string, params?: (string | number)[]) => Promise<Row[]>;
  /** The screen's filter bar. The question's own filters replace same-kind ones. */
  base: PitchFilter;
  baseLabel: string;
  teamLabel: string;
  minPA: number;
  minN: number;
  /** Canonical hitters on the scoped team. A hitter outside it lifts the team filter. */
  teamPlayers: string[];
}

export type Cell = MetricValue | string | number | null;
export interface AnswerTable {
  columns: { key: string; label: string; metric?: MetricId }[];
  rows: { key: string; label: string; hitter?: string; muted?: boolean; cells: Record<string, Cell>; drill?: string }[];
}
export type AnswerChart =
  | { type: "bars"; metric: MetricId; items: { label: string; value: MetricValue; highlight?: boolean }[]; reference?: { label: string; value: number } }
  | { type: "line"; metric: MetricId; points: { label: string; value: number | null; num: number; den: number }[]; reference?: { label: string; value: number }; note: string }
  | { type: "zone"; where: string };
export interface Calculation {
  title: string;
  sql: string;
  params: (string | number)[];
}
export interface Answer {
  query: AskQuery;
  headline: string;
  sentences: string[];
  table: AnswerTable | null;
  chart: AnswerChart | null;
  filters: { label: string; source: "question" | "filter bar"; key: string }[];
  warnings: string[];
  notes: string[];
  /** SQL condition selecting the pitches behind the answer. */
  match: { where: string; label: string; unit: "pa" | "pitch" } | null;
  metrics: MetricId[];
  calculations: Calculation[];
  suggestions: string[];
}

// ---------------------------------------------------------------------------
const SPLIT_SQL: Record<SplitBy, { sql: string; label: string; word: string; order?: string[] }> = {
  pitchType: { sql: "pitch_type", label: "Pitch type", word: "pitch type" },
  pitchFamily: { sql: "pitch_group", label: "Pitch family", word: "pitch family", order: ["Fastball", "Breaking", "Offspeed", "Other"] },
  count: { sql: "count_str", label: "Count", word: "count", order: ["0-0", "0-1", "0-2", "1-0", "1-1", "1-2", "2-0", "2-1", "2-2", "3-0", "3-1", "3-2"] },
  countGroup: { sql: "count_bucket", label: "Count group", word: "count group", order: ["First Pitch", "Hitter Ahead", "Even", "Pitcher Ahead", "Full"] },
  hand: { sql: "pitcher_throws", label: "Pitcher hand", word: "pitcher hand", order: ["R", "L"] },
  attackZone: { sql: "attack_zone", label: "Zone", word: "zone", order: ["Heart", "Shadow", "Chase", "Waste"] },
  location: { sql: "loc_vertical || '-' || loc_horizontal_rel", label: "Location", word: "location", order: ["Up-In", "Up-Middle", "Up-Away", "Middle-In", "Middle-Middle", "Middle-Away", "Down-In", "Down-Middle", "Down-Away"] },
  velocity: { sql: "CASE WHEN rel_speed < 80 THEN 'Under 80' WHEN rel_speed < 85 THEN '80–84.9' WHEN rel_speed < 90 THEN '85–89.9' WHEN rel_speed < 95 THEN '90–94.9' WHEN rel_speed >= 95 THEN '95+' END", label: "Velocity (mph)", word: "velocity band", order: ["Under 80", "80–84.9", "85–89.9", "90–94.9", "95+"] },
  season: { sql: "CASE WHEN month(game_date) >= 8 THEN 'Fall ' ELSE 'Spring ' END || CAST(year(game_date) AS VARCHAR)", label: "Season", word: "season" },
  outs: { sql: "CAST(outs AS VARCHAR)", label: "Outs", word: "number of outs", order: ["0", "1", "2"] },
};
const splitValueLabel = (by: SplitBy, v: string): string => (by === "pitchType" ? (PITCH_TYPE_NAME[v] ?? v) : by === "hand" ? `vs ${v}HP` : by === "outs" ? `${v} out${v === "1" ? "" : "s"}` : by === "location" ? v.replace("-", " ").toLowerCase().replace(/^./, (c) => c.toUpperCase()) : v);

/** Deterministic phrase variety: the same question always picks the same wording. */
function pick(seed: string, options: string[]): string {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return options[h % options.length];
}

export function filterPhrase(f: PitchFilter): string {
  const bits = describeFilter(f).filter((d) => !["dateFrom", "dateTo", "lastPA", "lastGames", "paRange", "gameRange", "gameIds"].includes(d.key));
  const order = (k: string) => (["pitchTypes", "pitchGroups"].includes(k) ? 0 : ["vertical", "horizontal", "beyond", "attackZones", "inZone"].includes(k) ? 1 : k === "pitcherHand" ? 3 : 2);
  return bits
    .sort((a, b) => order(a.key) - order(b.key))
    .map((d) => {
      if (d.key === "pitchTypes" || d.key === "pitchGroups") return `on ${d.label}`;
      if (d.key === "twoStrikes" || d.key === "risp" || d.key === "outs") return `with ${d.label}`;
      if (d.key === "counts") return /0-0/.test(d.label) && !/,/.test(d.label) ? "on the first pitch" : `in ${/,/.test(d.label) ? d.label : d.label.replace(/ count$/, "")}${/,/.test(d.label) ? "" : " counts"}`;
      if (d.key === "buckets") return ({ "hitter ahead": "when ahead in the count", "hitter behind": "when behind in the count", "even counts": "in even counts", "full count": "in full counts", "first pitch": "on the first pitch" } as Record<string, string>)[d.label] ?? `(${d.label})`;
      if (d.key === "attackZones") return `in the ${d.label}`;
      if (d.key === "vertical" || d.key === "horizontal") return "";
      if (d.key === "veloMin" || d.key === "veloMax" || d.key === "veloOver" || d.key === "veloUnder") return `at ${d.label}`.replace("at over", "over").replace("at under", "under");
      return d.label;
    })
    .concat(f.vertical?.length || f.horizontal?.length ? [`located ${[...(f.vertical ?? []), ...(f.horizontal ?? [])].map((x) => ({ Up: "up", Down: "down", Middle: "middle", In: "in", Away: "away" })[x]).join(" and ")}`] : [])
    .filter(Boolean)
    .join(" ");
}
function timePhrase(f: PitchFilter): string {
  if (f.lastPA) return `over the last ${f.lastPA} PA`;
  if (f.lastGames) return `over the last ${f.lastGames} games`;
  if (f.dateFrom && f.dateTo) return f.dateFrom === f.dateTo ? `on ${fmtDate(f.dateFrom)}` : `from ${fmtDate(f.dateFrom)} to ${fmtDate(f.dateTo)}`;
  if (f.dateFrom) return `since ${fmtDate(f.dateFrom)}`;
  if (f.dateTo) return `through ${fmtDate(f.dateTo)}`;
  return "";
}

/** Rejects anything outside the allowlists before SQL is built. */
export function validateQuery(q: AskQuery): AskQuery {
  for (const m of q.metrics) if (!isMetricId(m)) throw new Error(`Unknown metric: ${String(m)}`);
  for (const c of q.combo ?? []) if (!isMetricId(c.metric) || !["high", "low"].includes(c.want)) throw new Error("Unknown metric combination");
  if (q.splitBy && !Object.hasOwn(SPLIT_SQL, q.splitBy)) throw new Error(`Unknown split: ${String(q.splitBy)}`);
  const int = (v: number | undefined, lo: number, hi: number) => (v === undefined || !Number.isFinite(v) ? undefined : Math.min(hi, Math.max(lo, Math.round(v))));
  const out: AskQuery = { ...q, players: q.players.slice(0, 4), metrics: [...new Set(q.metrics)] };
  const set = <K extends "limit" | "minimumOverallPA" | "minimumOpportunities" | "window">(k: K, v: number | undefined) => (v === undefined ? delete out[k] : (out[k] = v));
  set("limit", int(q.limit, 1, 50));
  set("minimumOverallPA", int(q.minimumOverallPA, 0, 100000));
  set("minimumOpportunities", int(q.minimumOpportunities, 1, 100000));
  set("window", int(q.window, 5, 500));
  return out;
}

const name = (n: string) => displayName(n);
const poss = (n: string) => (/s$/i.test(n) ? `${n}’` : `${n}’s`);
const mLabel = (id: MetricId) => (["avg", "obp", "slg", "ops", "iso"].includes(id) ? METRICS[id].abbr : METRICS[id].name.toLowerCase());
const beats = (id: MetricId, d: number) => (d === 0 ? "the same as" : d > 0 ? "higher than" : "lower than");
const absDiff = (id: MetricId, d: number) => fmtDiff(id, Math.abs(d)).replace("+", "").replace(" pp", " points");

/** Drops follow-ups the question already contains. */
const fresh = (q: AskQuery, s: string) => !(q.filter.twoStrikes && /^Only with two strikes/.test(s)) && !(q.filter.pitcherHand && /lefties/.test(s));

export async function answerQuestion(raw: AskQuery, ctx: AskContext): Promise<Answer> {
  const a = await compute(raw, ctx);
  a.suggestions = a.suggestions.filter((s) => fresh(a.query, s));
  return a;
}
async function compute(raw: AskQuery, ctx: AskContext): Promise<Answer> {
  const q = validateQuery(raw);
  const calculations: Calculation[] = [];
  const sql = async (title: string, text: string, params: (string | number)[]) => {
    calculations.push({ title, sql: text, params });
    return ctx.run(text, params);
  };
  const base: PitchFilter = { ...ctx.base };
  const outside = q.players.filter((p) => !ctx.teamPlayers.includes(p));
  if (outside.length) delete base.team;
  const eff = refineFilter(base, q.filter);
  const seed = JSON.stringify([q.intent, q.metrics, q.players, q.filter]);
  const answer: Answer = {
    query: q, headline: "", sentences: [], table: null, chart: null, warnings: [], notes: [], match: null, metrics: q.metrics, calculations, suggestions: [],
    filters: [
      ...describeFilter(q.filter).map((d) => ({ ...d, source: "question" as const })),
      ...describeFilter(eff).filter((d) => !(d.key in q.filter)).map((d) => ({ ...d, source: "filter bar" as const })),
    ],
  };
  if (outside.length && ctx.base.team) answer.notes.push(`${outside.map(name).join(" and ")} ${outside.length > 1 ? "are" : "is"} outside the current team filter, so it was lifted for this answer.`);
  if (q.filter.pitchGroups?.includes("Offspeed") && !q.filter.pitchGroups.includes("Breaking")) answer.notes.push("Offspeed means changeups, splitters and knuckleballs. Breaking balls are a separate family.");
  if (q.metrics.some((m) => METRICS[m].level === "pa") && (q.filter.pitchTypes || q.filter.pitchGroups || q.filter.counts || q.filter.buckets || q.filter.twoStrikes || q.filter.veloMin || q.filter.veloOver || q.filter.vertical)) answer.notes.push("Plate-appearance results are counted when the final pitch matches these filters.");

  /** Per-hitter aggregates under a filter, plus each hitter's overall PA. */
  const byHitter = async (title: string, f: PitchFilter, metrics: MetricId[]) => {
    const b = new Binder();
    const text = `WITH qualified AS (
  SELECT batter_name, count(*) FILTER (WHERE is_pa_terminal_pitch AND pa_is_complete) AS overall_pa
  FROM enriched_pitches WHERE ${whereBound(overallScope(f), b)} GROUP BY 1
)
SELECT e.batter_name, any_value(q.overall_pa) AS overall_pa,
  ${metricCols(metrics)}
FROM enriched_pitches e JOIN qualified q USING (batter_name)
WHERE ${whereBound(f, b, "e.")}
GROUP BY 1`;
    return (await sql(title, text, b.params)).map((r): Row => ({ ...r, batter_name: String(r.batter_name), overall_pa: Number(r.overall_pa) }));
  };
  const minPA = q.minimumOverallPA ?? ctx.minPA;
  const minOpp = q.minimumOpportunities ?? ctx.minN;
  const situation = [filterPhrase(q.filter), timePhrase(q.filter)].filter(Boolean).join(" ");
  const where = situation ? ` ${situation}` : "";
  const drill = (f: PitchFilter, m?: MetricId) => `${whereSql(f)}${m && METRICS[m].den && METRICS[m].kind !== "count" ? ` AND ${METRICS[m].den}` : ""}`;
  const thin = (v: MetricValue, who?: string) => {
    if (v.value !== null && !enough(v)) answer.warnings.push(`Small sample${who ? ` for ${who}` : ""}: ${v.den} ${METRICS[v.id].unit}. ABWizard treats ${METRICS[v.id].minSample} as the least it would read much into for ${mLabel(v.id)}.`);
  };
  const interval = (v: MetricValue) => {
    if (METRICS[v.id].kind !== "rate" || !v.den) return "";
    const w = wilson(v.num, v.den)!;
    return `With this many chances, the 95% range is ${fmtValue(v.id, w.lo)} to ${fmtValue(v.id, w.hi)}.`;
  };
  const empty = (who: string) => {
    answer.headline = `No matching pitches for ${who}${where}.`;
    answer.sentences.push("Nothing in the imported data meets every filter at once. Try removing one of the filters below, or widening the dates.");
    return answer;
  };
  const subject = q.players.length === 1 ? name(q.players[0]) : ctx.teamLabel;
  const scoped = (players: string[]): PitchFilter => (players.length ? { ...eff, batters: players } : eff);

  switch (q.intent) {
    case "definition": {
      if (!q.metrics.length) {
        answer.headline = "Every statistic is a numerator over a denominator, calculated in your browser from the imported pitches.";
        answer.sentences.push("Open Methodology for the full glossary: what each statistic counts, what it leaves out, and how much data it needs.");
        return answer;
      }
      const [a, b2] = q.metrics;
      answer.filters = [];
      if (b2) {
        answer.headline = `${METRICS[a].name} and ${METRICS[b2].name} measure different things.`;
        for (const m of q.metrics.slice(0, 4)) answer.sentences.push(`${METRICS[m].name}: ${METRICS[m].definition} (${METRICS[m].numerator} ÷ ${METRICS[m].denominator}.)`);
        const s = new Set([a, b2]);
        if (s.has("freeze") && s.has("chase")) answer.sentences.push("Freeze looks only at pitches in the zone and counts takes. Chase looks only at pitches out of the zone and counts swings. A passive hitter can have a high freeze rate and a low chase rate at the same time.");
      } else {
        answer.headline = `${METRICS[a].name}: ${METRICS[a].definition}`;
        answer.sentences.push(`Calculated as ${METRICS[a].numerator.toLowerCase()} divided by ${METRICS[a].denominator.toLowerCase()}.`, `What counts: ${METRICS[a].eligibility}`, `Missing data: ${METRICS[a].missing}`);
      }
      answer.table = { columns: [{ key: "num", label: "Numerator" }, { key: "den", label: "Denominator" }, { key: "dir", label: "Better for the hitter" }, { key: "min", label: "Suggested minimum" }], rows: q.metrics.map((m) => ({ key: m, label: METRICS[m].name, cells: { num: METRICS[m].numerator, den: METRICS[m].denominator, dir: { higher: "Higher", lower: "Lower", neutral: "Neither, it describes style" }[METRICS[m].direction], min: `${METRICS[m].minSample} ${METRICS[m].unit}` } })) };
      answer.suggestions = [`Who has the ${METRICS[a].direction === "lower" ? "lowest" : "highest"} ${METRICS[a].name.toLowerCase()}?`, `What is the team's ${METRICS[a].name.toLowerCase()}?`];
      return answer;
    }

    case "summary": {
      const p = q.players[0];
      const rows = await byHitter("Hitter and teammates", { ...eff, batters: undefined }, q.metrics);
      const me = rows.find((r) => r.batter_name === p);
      if (!me) return empty(name(p));
      const mates = sumRows(rows.filter((r) => r !== me), q.metrics);
      answer.headline = `${name(p)}${where}: ${fmtMetric(readMetric(me, "ops"))}`;
      const good: string[] = [];
      const bad: string[] = [];
      for (const m of q.metrics) {
        const v = readMetric(me, m);
        const t = readMetric(mates, m);
        if (v.value === null || t.value === null || !enough(v)) continue;
        const e = evaluate(m, v.value - t.value);
        const line = `${mLabel(m)} ${fmtValue(m, v.value)} (teammates ${fmtValue(m, t.value)})`;
        if (e > 0) good.push(line);
        if (e < 0) bad.push(line);
      }
      if (good.length) answer.sentences.push(`Better than his teammates’ combined rate: ${good.join("; ")}.`);
      if (bad.length) answer.sentences.push(`Behind his teammates’ combined rate: ${bad.join("; ")}.`);
      if (!good.length && !bad.length) answer.sentences.push("There is not enough data in this selection to compare him with teammates.");
      answer.sentences.push("The full scouting report adds count tendencies, pitch types, sequence findings and recent trends.");
      answer.table = compareTable([{ label: name(p), hitter: p, row: me }, { label: "Teammates", row: mates }], q.metrics, (h) => drill(scoped(h ? [h] : [])));
      answer.match = { where: drill(scoped([p])), label: `${poss(lastName(p))} pitches`, unit: "pitch" };
      answer.suggestions = [`What are ${poss(name(p))} strongest and weakest pitch types?`, `What happens to ${poss(name(p))} approach with two strikes?`, `What sequences produce the most whiffs for ${name(p)}?`];
      return answer;
    }

    case "stat":
    case "vs_team": {
      const p = q.players[0];
      const rows = await byHitter(p ? "Hitter and teammates" : "Team, by hitter", { ...eff, batters: undefined }, q.metrics);
      const meRow = p ? rows.find((r) => r.batter_name === p) : sumRows(rows, q.metrics);
      const m = q.metrics[0];
      if (!meRow || !rows.length) return empty(subject);
      const v = readMetric(meRow, m);
      if (v.value === null || (METRICS[m].kind === "count" && !v.den)) {
        empty(subject);
        answer.sentences.unshift(`${subject} had no ${METRICS[m].unit} that count toward ${mLabel(m)}${where}.`);
        return answer;
      }
      const mates = p ? sumRows(rows.filter((r) => r !== meRow), q.metrics) : null;
      const t = mates ? readMetric(mates, m) : null;
      if (METRICS[m].kind === "count") answer.headline = `${subject}: ${fmtValue(m, v.value)} ${METRICS[m].unit}${where}.`;
      else if (q.metrics.length > 1 && q.intent === "vs_team") {
        const better = q.metrics.filter((x) => compareEval(meRow, mates!, x) > 0);
        const worse = q.metrics.filter((x) => compareEval(meRow, mates!, x) < 0);
        answer.headline = `${name(p!)} is better than his teammates’ combined rate on ${better.length} of ${better.length + worse.length} measures${where}.`;
        if (better.length) answer.sentences.push(`Ahead: ${better.map((x) => `${mLabel(x)} ${diffText(meRow, mates!, x)}`).join("; ")}.`);
        if (worse.length) answer.sentences.push(`Behind: ${worse.map((x) => `${mLabel(x)} ${diffText(meRow, mates!, x)}`).join("; ")}.`);
      } else {
        const val = fmtMetric(v);
        answer.headline = pick(seed, [`${poss(subject)} ${mLabel(m)}${where} is ${val}.`, `${val}: that is ${poss(subject)} ${mLabel(m)}${where}.`, `${subject}: ${val} ${mLabel(m)}${where}.`]);
        if (t && t.value !== null) answer.sentences.push(`That is ${v.value === t.value ? "the same as" : `${absDiff(m, v.value - t.value)} ${beats(m, v.value - t.value)}`} his teammates’ combined ${fmtMetric(t)} in the same situation.`);
        const qual = rows.filter((r) => Number(r.overall_pa) >= minPA && readMetric(r, m).den >= minOpp);
        if (p && qual.length >= 5 && qual.includes(meRow) && METRICS[m].direction !== "neutral") {
          const better = qual.filter((r) => evaluate(m, readMetric(r, m).value! - v.value!) > 0).length;
          answer.sentences.push(`He ranks ${ordinal(better + 1)} of ${qual.length} hitters with at least ${minPA} PA and ${minOpp} ${METRICS[m].unit}.`);
        }
        const iv = interval(v);
        if (iv) answer.sentences.push(iv);
      }
      if (q.metrics.length > 1 && q.intent === "stat") answer.sentences.push(`Also: ${q.metrics.slice(1, 6).map((x) => readMetric(meRow, x)).filter((x) => x.value !== null).map((x) => `${mLabel(x.id)} ${fmtMetric(x)}`).join(", ")}.`);
      if (METRICS[m].kind !== "count") thin(v);
      answer.table = compareTable([{ label: subject, hitter: p, row: meRow }, ...(mates ? [{ label: "Teammates", row: mates }] : [])], q.metrics, (h) => drill(scoped(h ? [h] : [])));
      if (p && q.metrics.length === 1 && t && t.value !== null) answer.chart = { type: "bars", metric: m, items: rankItems(rows, m, minPA, minOpp, p), reference: { label: "Teammates", value: t.value } };
      else if (!p && rows.length > 1 && q.metrics.length === 1 && METRICS[m].kind !== "count") answer.chart = { type: "bars", metric: m, items: rankItems(rows, m, minPA, minOpp), reference: { label: "Team", value: v.value } };
      answer.match = { where: drill(scoped(p ? [p] : []), m), label: METRICS[m].kind === "count" ? "matching pitches" : METRICS[m].unit, unit: METRICS[m].level };
      const mn = METRICS[m].name.toLowerCase();
      answer.suggestions = p
        ? [q.filter.pitcherHand ? `What is ${poss(name(p))} ${mn} by pitch type?` : `What about against lefties?`, `Has ${name(p)} improved his ${mn} over his last 50 PA?`, `Who has the ${METRICS[m].direction === "lower" ? "lowest" : "highest"} ${mn}?`]
        : [`Who has the ${METRICS[m].direction === "lower" ? "lowest" : "highest"} ${mn}?`, `What is the team's ${mn} by pitch type?`, "Only with two strikes"];
      return answer;
    }

    case "compare": {
      const rows = await byHitter("Each hitter and the team", { ...eff, batters: undefined }, q.metrics);
      const mine = q.players.map((p) => ({ p, row: rows.find((r) => r.batter_name === p) }));
      const missing = mine.filter((x) => !x.row).map((x) => name(x.p));
      const have = mine.filter((x): x is { p: string; row: Row } => Boolean(x.row));
      if (missing.length) answer.warnings.push(`No matching pitches for ${missing.join(" and ")}.`);
      if (!have.length) return empty(q.players.map(name).join(" and "));
      const lead = new Map(have.map((h) => [h.p, [] as string[]]));
      for (const m of q.metrics) {
        if (METRICS[m].direction === "neutral") continue;
        const vals = have.map((h) => ({ p: h.p, v: readMetric(h.row, m) })).filter((x) => x.v.value !== null && x.v.den >= minOpp);
        if (vals.length < 2) continue;
        const best = [...vals].sort((a, b) => (METRICS[m].direction === "lower" ? a.v.value! - b.v.value! : b.v.value! - a.v.value!));
        if (best[0].v.value !== best[1].v.value) lead.get(best[0].p)!.push(`${mLabel(m)} (${fmtValue(m, best[0].v.value)} to ${fmtValue(m, best[1].v.value)})`);
      }
      if (q.metrics.length === 1) {
        const m = q.metrics[0];
        const s = have.map((h) => ({ p: h.p, v: readMetric(h.row, m) })).filter((x) => x.v.value !== null).sort((a, b) => (METRICS[m].direction === "lower" ? a.v.value! - b.v.value! : b.v.value! - a.v.value!));
        if (s.length) {
          answer.headline = `${s.map((x) => `${name(x.p)} ${fmtMetric(x.v)}`).join(", ")}: ${mLabel(m)}${where}.`;
          if (s.length === 2 && METRICS[m].kind === "rate") {
            const d = diffInterval(s[0].v.num, s[0].v.den, s[1].v.num, s[1].v.den)!;
            answer.sentences.push(d.lo <= 0 && d.hi >= 0 ? "The gap is within the range these sample sizes would produce by chance, so treat them as similar." : "The gap is larger than these sample sizes would usually produce by chance.");
          }
          s.forEach((x) => thin(x.v, name(x.p)));
        }
      } else {
        answer.headline = `${have.map((h) => name(h.p)).join(" and ")}${where}, side by side.`;
        for (const [p, l] of lead) if (l.length) answer.sentences.push(`${name(p)} leads in ${l.join(", ")}.`);
        const small = have.filter((h) => readMetric(h.row, "pa").den < 20 && q.metrics.includes("pa"));
        if (small.length) answer.warnings.push(`Small samples for ${small.map((h) => name(h.p)).join(", ")}.`);
        for (const h of have) {
          const low = q.metrics.map((m) => readMetric(h.row, m)).filter((v) => v.value !== null && !enough(v)).length;
          if (low > q.metrics.length / 2) answer.warnings.push(`Most of ${poss(name(h.p))} numbers here rest on small samples.`);
        }
      }
      answer.table = compareTable([...have.map((h) => ({ label: name(h.p), hitter: h.p, row: h.row })), { label: ctx.teamLabel, row: sumRows(rows, q.metrics) }], q.metrics, (h) => drill(scoped(h ? [h] : [])));
      const m0 = q.metrics.find((m) => METRICS[m].kind === "rate") ?? q.metrics[0];
      answer.chart = { type: "bars", metric: m0, items: have.map((h) => ({ label: name(h.p), value: readMetric(h.row, m0) })), reference: refOf(ctx.teamLabel, readMetric(sumRows(rows, q.metrics), m0)) };
      answer.match = { where: drill(scoped(have.map((h) => h.p))), label: "matching pitches", unit: "pitch" };
      answer.suggestions = ["Only with two strikes", "What about against sliders?", "Only the last 50 PA"];
      return answer;
    }

    case "leaderboard": {
      const m = q.metrics[0];
      const rows = await byHitter("Every hitter", eff, q.metrics);
      const all = rows.map((r) => ({ r, v: readMetric(r, m) }));
      const ok = all.filter((x) => Number(x.r.overall_pa) >= minPA && x.v.value !== null && x.v.den >= (METRICS[m].kind === "count" ? 0 : minOpp));
      if (!all.length) return empty(ctx.teamLabel);
      if (!ok.length) {
        const most = all.reduce((a, b) => (b.v.den > a.v.den ? b : a));
        answer.headline = `No hitter qualifies${where}.`;
        answer.sentences.push(`Ranking needs ${minPA} PA overall and ${minOpp} ${METRICS[m].unit}. The most anyone has is ${most.v.den} (${name(String(most.r.batter_name))}).`);
        answer.table = rowsTable(all.sort((a, b) => b.v.den - a.v.den).slice(0, 10), q.metrics);
        return answer;
      }
      const dir = q.sort === "ascending" ? 1 : -1;
      ok.sort((a, b) => dir * (a.v.value! - b.v.value!) || b.v.den - a.v.den || String(a.r.batter_name).localeCompare(String(b.r.batter_name)));
      const n = q.limit ?? 10;
      const top = ok.slice(0, n);
      const first = top[0];
      const extreme = q.sort === "ascending" ? "lowest" : "highest";
      const nm = name(String(first.r.batter_name));
      const tied = ok.filter((x) => x.v.value === first.v.value).length;
      answer.headline = tied > 1 ? `${tied} hitters share the ${extreme} ${mLabel(m)}${where}: ${fmtValue(m, first.v.value)}.` : pick(seed, [`${nm} has the ${extreme} ${mLabel(m)}${where}: ${fmtMetric(first.v)}.`, `The ${extreme} ${mLabel(m)}${where} belongs to ${nm}: ${fmtMetric(first.v)}.`]);
      if (top[1]) answer.sentences.push(`Next: ${top.slice(1, 4).map((x) => `${name(String(x.r.batter_name))} ${fmtMetric(x.v)}`).join(", ")}.`);
      const team = readMetric(sumRows(rows, q.metrics), m);
      if (METRICS[m].kind !== "count") answer.sentences.push(`${ctx.teamLabel} combined: ${fmtMetric(team)}.`);
      answer.notes.push(`Ranked among ${ok.length} hitters with at least ${minPA} PA overall and ${minOpp} ${METRICS[m].unit} in this situation. ${all.length - ok.length} did not qualify.`);
      if (METRICS[m].direction === "neutral") answer.notes.push(`${METRICS[m].name} describes style. Higher is not better or worse on its own.`);
      thin(first.v, nm);
      answer.table = rowsTable(top, q.metrics);
      answer.chart = { type: "bars", metric: m, items: top.map((x, i) => ({ label: name(String(x.r.batter_name)), value: x.v, highlight: i === 0 })), reference: refOf(ctx.teamLabel, team) };
      answer.match = { where: drill({ ...eff, batters: [String(first.r.batter_name)] }, m), label: `${poss(lastName(String(first.r.batter_name)))} ${METRICS[m].unit}`, unit: METRICS[m].level };
      answer.suggestions = [q.filter.twoStrikes ? "Only on breaking balls" : "Only with two strikes", q.filter.pitcherHand ? "Only the last 50 PA" : "Only against lefties", `Tell me about ${nm}`];
      return answer;
    }

    case "split": {
      const by = SPLIT_SQL[q.splitBy!];
      const f = scoped(q.players);
      const b = new Binder();
      const text = `SELECT CAST(${by.sql} AS VARCHAR) AS split, ${metricCols(q.metrics)}
FROM enriched_pitches WHERE ${whereBound(f, b)} AND ${by.sql} IS NOT NULL GROUP BY 1`;
      const rows = await sql(`By ${by.word}`, text, b.params);
      if (!rows.length) return empty(subject);
      const m = q.metrics[0];
      const items = rows.map((r) => ({ r, key: String(r.split), v: readMetric(r, m) }));
      const pos = (k: string) => (by.order ? by.order.indexOf(k) : 0);
      const read = items.filter((x) => x.v.value !== null && x.v.den >= minOpp);
      const total = readMetric(sumRows(rows, q.metrics), m);
      if (q.sort && read.length) {
        const s = [...read].sort((a, b2) => (q.sort === "ascending" ? 1 : -1) * (a.v.value! - b2.v.value!));
        answer.headline = `${poss(subject)} ${q.sort === "ascending" ? "lowest" : "highest"} ${mLabel(m)}${where} by ${by.word}: ${splitValueLabel(q.splitBy!, s[0].key)}, ${fmtMetric(s[0].v)}.`;
        if (q.sort !== "ascending" && s[0].v.value === 0) answer.headline = `${poss(subject)} ${mLabel(m)}${where} is zero on every ${by.word} with at least ${minOpp} ${METRICS[m].unit}.`;
        if (s[1]) answer.sentences.push(`Next: ${s.slice(1, 3).map((x) => `${splitValueLabel(q.splitBy!, x.key)} ${fmtMetric(x.v)}`).join(", ")}.`);
        thin(s[0].v, splitValueLabel(q.splitBy!, s[0].key));
      } else answer.headline = `${poss(subject)} ${q.metrics.length === 1 ? mLabel(m) : "numbers"}${where}, by ${by.word}.`;
      if (total.value !== null) answer.sentences.push(`Across all of these: ${fmtMetric(total)}.`);
      const small = items.length - read.length;
      if (small) answer.notes.push(`${small} ${by.word}${small > 1 ? "s have" : " has"} fewer than ${minOpp} ${METRICS[m].unit} and ${small > 1 ? "are" : "is"} shown dimmed${q.sort ? " and not ranked" : ""}.`);
      const sorted = by.order && !q.sort ? items.sort((a, b2) => pos(a.key) - pos(b2.key)) : items.sort((a, b2) => (q.sort === "ascending" ? 1 : -1) * ((a.v.den >= minOpp ? (a.v.value ?? 0) : q.sort === "ascending" ? 9e9 : -9e9) - (b2.v.den >= minOpp ? (b2.v.value ?? 0) : q.sort === "ascending" ? 9e9 : -9e9)));
      answer.table = {
        columns: [{ key: "split", label: by.label }, ...q.metrics.map((x) => ({ key: x, label: METRICS[x].abbr, metric: x }))],
        rows: sorted.map((x) => ({ key: x.key, label: splitValueLabel(q.splitBy!, x.key), muted: x.v.den < minOpp, cells: Object.fromEntries(q.metrics.map((id) => [id, readMetric(x.r, id)])), drill: `${drill(f, m)} AND CAST(${by.sql} AS VARCHAR) = '${x.key.replace(/'/g, "''")}'` })),
      };
      if (METRICS[m].kind !== "count") answer.chart = q.splitBy === "location" ? { type: "zone", where: drill(f, m) } : { type: "bars", metric: m, items: sorted.filter((x) => x.v.value !== null && (!q.sort || x.v.den >= minOpp)).map((x) => ({ label: splitValueLabel(q.splitBy!, x.key), value: x.v })), reference: refOf("All", total) };
      answer.match = { where: drill(f, m), label: METRICS[m].unit, unit: "pitch" };
      answer.suggestions = ["Only with two strikes", "Only against lefties", q.splitBy === "count" ? "By pitch type" : "By count"];
      return answer;
    }

    case "context": {
      const f = scoped(q.players);
      const rest = { ...refineFilter(base, {}), ...(q.players.length ? { batters: q.players } : {}) };
      const b = new Binder();
      const inside = whereBound(q.filter, b);
      const text = `SELECT coalesce(${inside}, FALSE) AS inside, ${metricCols(q.metrics)}
FROM enriched_pitches WHERE ${whereBound(rest, b)} GROUP BY 1`;
      const rows = await sql("Inside and outside the situation", text, b.params);
      const inn = rows.find((r) => r.inside === true);
      const out = rows.find((r) => r.inside === false);
      if (!inn || !out) return empty(subject);
      const moves = q.metrics
        .map((m) => ({ m, a: readMetric(inn, m), b: readMetric(out, m) }))
        .filter((x) => x.a.value !== null && x.b.value !== null && x.a.den >= minOpp)
        .sort((x, y) => Math.abs(y.a.value! - y.b.value!) - Math.abs(x.a.value! - x.b.value!));
      if (!moves.length) return empty(subject);
      const t = moves[0];
      answer.headline = `${where.trim().replace(/^./, (c) => c.toUpperCase())}, ${poss(subject)} ${mLabel(t.m)} goes from ${fmtValue(t.m, t.b.value)} to ${fmtValue(t.m, t.a.value)}.`;
      for (const x of moves.slice(1, 4)) answer.sentences.push(`${METRICS[x.m].name}: ${fmtMetric(x.a)}, compared with ${fmtMetric(x.b)} otherwise.`);
      if (q.filter.twoStrikes) answer.sentences.push("Most hitters expand with two strikes to protect the plate, so more swings and more chase are expected here. Compare him with teammates before reading it as a problem.");
      if (q.players.length) {
        const team = await byHitter("Teammates in the same situation", { ...eff, batters: undefined }, q.metrics);
        const mates = sumRows(team.filter((r) => r.batter_name !== q.players[0]), q.metrics);
        const c = readMetric(mates, t.m);
        if (c.value !== null) answer.sentences.push(`Teammates in the same situation: ${fmtMetric(c)} ${mLabel(t.m)}.`);
        answer.table = compareTable([{ label: "In this situation", row: inn, hitter: undefined }, { label: "Otherwise", row: out }, { label: "Teammates, same situation", row: mates }], q.metrics, () => drill(f));
      } else answer.table = compareTable([{ label: "In this situation", row: inn }, { label: "Otherwise", row: out }], q.metrics, () => drill(f));
      thin(t.a);
      answer.match = { where: drill(f), label: "pitches in this situation", unit: "pitch" };
      answer.suggestions = [q.players[0] ? `Compare ${name(q.players[0])} to the team with two strikes` : "Who has the highest two-strike contact rate?", "Only against lefties", "Only on breaking balls"];
      return answer;
    }

    case "periods": {
      const [p1, p2] = q.periods!;
      const get = async (ref: typeof p1) => {
        const f = refineFilter(scoped(q.players), ref.filter);
        const b = new Binder();
        const [r] = await sql(ref.label, `SELECT ${metricCols(["pa", ...q.metrics])} FROM enriched_pitches WHERE ${whereBound(f, b)}`, b.params);
        return { f, r };
      };
      const a = await get(p1);
      const c = await get(p2);
      const paA = readMetric(a.r, "pa").den;
      const paC = readMetric(c.r, "pa").den;
      if (!paA || !paC) {
        answer.headline = `${!paA ? p1.label : p2.label} has no plate appearances for ${subject} with the current filters.`;
        return answer;
      }
      const ch = q.metrics.map((m) => ({ m, a: readMetric(a.r, m), b: readMetric(c.r, m) })).filter((x) => x.a.value !== null && x.b.value !== null);
      const real = ch.filter((x) => METRICS[x.m].kind === "rate" && enough(x.a) && enough(x.b) && (() => { const d = diffInterval(x.b.num, x.b.den, x.a.num, x.a.den)!; return d.lo > 0 || d.hi < 0; })());
      answer.headline = q.metrics.length === 1 && ch[0] ? `${poss(subject)} ${mLabel(ch[0].m)}: ${fmtMetric(ch[0].a)} in ${p1.label}, ${fmtMetric(ch[0].b)} in ${p2.label}.` : `${subject}: ${p1.label} (${paA.toLocaleString()} PA) and ${p2.label} (${paC.toLocaleString()} PA).`;
      if (real.length) answer.sentences.push(`Changes larger than the sample sizes would usually produce by chance: ${real.map((x) => `${mLabel(x.m)} ${fmtValue(x.m, x.a.value)} → ${fmtValue(x.m, x.b.value)}`).join("; ")}.`);
      else answer.sentences.push("No rate here changed by more than these sample sizes would usually produce by chance.");
      answer.sentences.push("This describes what happened. The opposition, and whether games were scrimmages, can differ between periods.");
      answer.table = {
        columns: [{ key: "period", label: "Period" }, { key: "pa", label: "PA", metric: "pa" }, ...q.metrics.filter((m) => m !== "pa").map((m) => ({ key: m, label: METRICS[m].abbr, metric: m }))],
        rows: [[p1, a], [p2, c]].map(([ref, x]) => { const rr = ref as typeof p1; const xx = x as typeof a; return { key: rr.label, label: rr.label, cells: { pa: readMetric(xx.r, "pa"), ...Object.fromEntries(q.metrics.map((m) => [m, readMetric(xx.r, m)])) }, drill: drill(xx.f) }; }),
      };
      answer.match = { where: drill(c.f), label: `pitches in ${p2.label}`, unit: "pitch" };
      answer.suggestions = ["Which hitters have improved their chase rate over their last 50 PA?", "Only against lefties", "Only on breaking balls"];
      return answer;
    }

    case "improvement": {
      const w = q.window ?? 50;
      const m0 = q.metrics[0];
      const f = { ...refineFilter(ctx.base, q.filter), ...(outside.length ? { team: undefined } : {}) };
      for (const k of ["dateFrom", "dateTo", "lastPA", "lastGames"] as const) if (f[k] && !(k in q.filter)) { delete f[k]; answer.notes.push("The filter bar’s date range is set aside so both windows can be filled."); }
      answer.filters = answer.filters.filter((x) => !["dateFrom", "dateTo", "lastPA", "lastGames"].includes(x.key));
      const now = await byHitter(`Last ${w} PA`, { ...f, paRange: [0, w] }, q.metrics);
      const old = await byHitter(`The ${w} PA before that`, { ...f, paRange: [w + 1, 2 * w] }, q.metrics);
      const pairs = now
        .map((r) => ({ p: String(r.batter_name), r, o: old.find((x) => x.batter_name === r.batter_name) }))
        .filter((x): x is typeof x & { o: Row } => Boolean(x.o) && Number(x.o!.overall_pa) >= w);
      if (q.players.length) {
        const x = pairs.find((y) => y.p === q.players[0]);
        if (!x) {
          answer.headline = `${name(q.players[0])} does not have ${2 * w} plate appearances to compare.`;
          answer.sentences.push(`This comparison needs a full last ${w} and a full ${w} before it. Try a smaller window.`);
          answer.suggestions = [`Has ${name(q.players[0])} improved over his last 25 PA?`];
          return answer;
        }
        const lines = q.metrics.map((m) => ({ m, a: readMetric(x.o, m), b: readMetric(x.r, m) })).filter((y) => y.a.value !== null && y.b.value !== null);
        const l = lines[0];
        if (!l) return empty(name(x.p));
        const d = l.b.value! - l.a.value!;
        const e = evaluate(l.m, d);
        answer.headline = `${poss(name(x.p))} ${mLabel(l.m)}${where} ${d === 0 ? "did not change" : `${e > 0 ? "improved" : e < 0 ? "got worse" : d > 0 ? "rose" : "fell"} from ${fmtValue(l.m, l.a.value)} to ${fmtValue(l.m, l.b.value)}`} over his last ${w} PA.`;
        answer.sentences.push(`Last ${w} PA: ${fmtMetric(l.b)}. The ${w} before: ${fmtMetric(l.a)}.`);
        for (const y of lines.slice(1, 5)) answer.sentences.push(`${METRICS[y.m].name}: ${fmtValue(y.m, y.a.value)} → ${fmtValue(y.m, y.b.value)}.`);
        if (METRICS[l.m].kind === "rate") {
          const i = diffInterval(l.b.num, l.b.den, l.a.num, l.a.den)!;
          answer.sentences.push(i.lo <= 0 && i.hi >= 0 ? "A change this size is within normal variation for samples like these." : "A change this size is larger than samples like these usually show by chance.");
        }
        thin(l.b);
        answer.table = compareTable([{ label: `Last ${w} PA`, row: x.r }, { label: `Previous ${w} PA`, row: x.o }], q.metrics, () => drill({ ...f, batters: [x.p], paRange: [0, w] }));
        answer.match = { where: drill({ ...f, batters: [x.p], paRange: [0, w] }, l.m), label: `${METRICS[l.m].unit} in his last ${w} PA`, unit: "pitch" };
        answer.suggestions = [`Show the trend in ${poss(name(x.p))} ${METRICS[l.m].name.toLowerCase()}`, `Which hitters have improved their ${METRICS[l.m].name.toLowerCase()} the most?`];
        return answer;
      }
      const ranked = pairs
        .map((x) => ({ ...x, a: readMetric(x.o, m0), b: readMetric(x.r, m0) }))
        .filter((x) => x.a.den >= minOpp && x.b.den >= minOpp && x.a.value !== null && x.b.value !== null)
        .map((x) => ({ ...x, d: x.b.value! - x.a.value! }));
      const good = METRICS[m0].direction === "lower" ? -1 : 1;
      const sign = q.byQuality === "worst" ? -good : good;
      const list = ranked.filter((x) => x.d * sign > 0).sort((x, y) => sign * (y.d - x.d));
      if (!ranked.length) {
        answer.headline = `No hitter has ${2 * w} plate appearances and enough ${METRICS[m0].unit} to compare.`;
        return answer;
      }
      const verb = METRICS[m0].direction === "neutral" ? (q.byQuality === "worst" ? "lowered" : "raised") : q.byQuality === "worst" ? "worsened" : "improved";
      answer.headline = list.length ? `${list.length} of ${ranked.length} hitters ${verb} their ${mLabel(m0)}${where} over their last ${w} PA. ${name(list[0].p)} changed the most: ${fmtValue(m0, list[0].a.value)} to ${fmtValue(m0, list[0].b.value)}.` : `None of the ${ranked.length} hitters with enough data ${verb} their ${mLabel(m0)}${where} over their last ${w} PA.`;
      const clear = METRICS[m0].kind === "rate" ? list.filter((x) => { const i = diffInterval(x.b.num, x.b.den, x.a.num, x.a.den)!; return i.lo > 0 || i.hi < 0; }) : [];
      if (list.length) answer.sentences.push(clear.length ? `Larger than normal variation for these samples: ${clear.map((x) => name(x.p)).join(", ")}.` : "None of these changes is larger than normal variation for samples of this size, so treat them as leads to check, not conclusions.");
      answer.notes.push(`Only hitters with ${2 * w} PA and at least ${minOpp} ${METRICS[m0].unit} in each window are included.`);
      answer.table = { columns: [{ key: "hitter", label: "Hitter" }, { key: "now", label: `Last ${w} PA`, metric: m0 }, { key: "before", label: `Previous ${w} PA`, metric: m0 }, { key: "change", label: "Change" }], rows: list.slice(0, q.limit ?? 15).map((x) => ({ key: x.p, label: name(x.p), hitter: x.p, cells: { now: x.b, before: x.a, change: fmtDiff(m0, x.d) }, drill: drill({ ...f, batters: [x.p], paRange: [0, w] }, m0) })) };
      if (list[0]) answer.match = { where: drill({ ...f, batters: [list[0].p], paRange: [0, w] }, m0), label: `${poss(lastName(list[0].p))} ${METRICS[m0].unit}, last ${w} PA`, unit: "pitch" };
      answer.suggestions = [q.byQuality === "worst" ? `Which hitters improved their ${METRICS[m0].name.toLowerCase()}?` : `Which hitters got worse at ${METRICS[m0].name.toLowerCase()} over their last ${w} PA?`, ...(list[0] ? [`Show the trend in ${poss(name(list[0].p))} ${METRICS[m0].name.toLowerCase()}`] : [])];
      return answer;
    }

    case "trend": {
      const m = q.metrics[0];
      const f = scoped(q.players);
      delete f.lastPA;
      const b = new Binder();
      const rows = await sql("One row per plate appearance", perPaSql(f, [m], b), b.params);
      const done = rows.filter((r) => r.done).length;
      const size = Math.min(q.window ?? 50, Math.max(10, Math.floor(done / 3)));
      if (done < 20) {
        answer.headline = `${subject} has only ${done} plate appearances here, too few for a trend.`;
        return answer;
      }
      const pts = rolling(rows, m, size);
      const all = readMetric(sumRows(rows, [m]), m);
      const last = pts.at(-1)!;
      const vals = pts.filter((p) => p.value.value !== null);
      if (!vals.length) return empty(subject);
      const hi = vals.reduce((x, y) => (y.value.value! > x.value.value! ? y : x));
      const lo = vals.reduce((x, y) => (y.value.value! < x.value.value! ? y : x));
      answer.headline = `${poss(subject)} ${mLabel(m)}${where} over the most recent ${size} PA is ${fmtMetric(last.value)}; overall it is ${fmtValue(m, all.value)}.`;
      answer.sentences.push(`Across rolling ${size}-PA windows it ranged from ${fmtValue(m, lo.value.value)} (ending ${fmtDate(lo.date)}) to ${fmtValue(m, hi.value.value)} (ending ${fmtDate(hi.date)}).`);
      answer.notes.push(`Each point pools the ${size} completed plate appearances ending there. Neighboring points share most of the same plate appearances.`);
      const step = Math.max(1, Math.floor(pts.length / 160));
      answer.chart = { type: "line", metric: m, points: pts.filter((_, i) => i % step === 0 || i === pts.length - 1).map((p) => ({ label: fmtDate(p.date), value: p.value.value, num: p.value.num, den: p.value.den })), reference: refOf("Overall", all), note: `Rolling ${size} PA` };
      answer.match = { where: drill(f, m), label: METRICS[m].unit, unit: "pitch" };
      answer.suggestions = q.players[0] ? [`Has ${name(q.players[0])} improved his ${METRICS[m].name.toLowerCase()} over his last 50 PA?`, "Only against lefties"] : ["Compare fall to spring", "Only against lefties"];
      return answer;
    }

    case "sequence": {
      const len = q.sequenceLength ?? 2;
      const f = scoped(q.players);
      const same = len === 3 && (q.filter.pitchGroups?.length || q.filter.pitchTypes?.length);
      const metrics = [...new Set<MetricId>(["pitches", ...q.metrics, "whiff"])];
      if (same) {
        // "Three breaking balls in a row": every pitch of the sequence matches.
        const b = new Binder();
        const step = (a: string) => whereBound({ pitchGroups: q.filter.pitchGroups, pitchTypes: q.filter.pitchTypes }, b, a);
        const text = `SELECT p3.pitch_uid, p3.pa_uid, p3.batter_name FROM enriched_pitches p3
JOIN enriched_pitches p2 ON p2.pa_uid = p3.pa_uid AND p2.pa_segment = p3.pa_segment AND p2.pa_pitch_seq = p3.pa_pitch_seq - 1
JOIN enriched_pitches p1 ON p1.pa_uid = p3.pa_uid AND p1.pa_segment = p3.pa_segment AND p1.pa_pitch_seq = p3.pa_pitch_seq - 2
WHERE ${step("p1.")} AND ${step("p2.")} AND ${whereBound(f, b, "p3.")}`;
        const rows = await sql("Three matching pitches in a row", text, b.params);
        const pas = new Set(rows.map((r) => String(r.pa_uid)));
        answer.headline = `${subject}: ${pas.size} plate appearance${pas.size === 1 ? "" : "s"} with three or more ${describeFilter({ pitchGroups: q.filter.pitchGroups, pitchTypes: q.filter.pitchTypes }).map((d) => d.label).join("/")} in a row.`;
        if (!rows.length) return answer;
        const ids = rows.map((r) => String(r.pitch_uid));
        const inIds = `pitch_uid IN (${ids.map((x) => `'${x.replace(/'/g, "''")}'`).join(", ")})`;
        const [r] = await ctx.run(`SELECT ${metricCols(metrics)} FROM enriched_pitches WHERE ${inIds}`);
        answer.sentences.push(`On the third (or later) one: ${(["swing", "chase", "whiff"] as MetricId[]).filter((m) => metrics.includes(m)).map((m) => `${mLabel(m)} ${fmtMetric(readMetric(r, m))}`).join(", ")}.`);
        answer.table = compareTable([{ label: "Third pitch or later", row: r }], metrics, () => inIds);
        answer.match = { where: inIds, label: "matching plate appearances", unit: "pa" };
        return answer;
      }
      const b = new Binder();
      const rows = await sql(`Every ${len}-pitch sequence`, commonSequencesSql(f, len, metrics, b), b.params);
      const m = q.metrics[0];
      const items = rows.map((r) => ({ seq: String(r.seq), r, v: readMetric(r, m), pas: Number(r.pas) }));
      const min = Math.max(minOpp, 10);
      const read = items.filter((x) => x.v.den >= min);
      if (!read.length) {
        answer.headline = `No ${len}-pitch sequence has ${min} ${METRICS[m].unit} for ${subject}${where}.`;
        answer.sentences.push("Sequences split the data thinly. Try the whole team, or a shorter sequence.");
        return answer;
      }
      // Whiffs: most misses first, as asked ("produce the most"); the rate is shown beside it.
      const byCount = ["whiff", "chase", "foul"].includes(m) && q.sort !== "ascending";
      read.sort((a, c) => (byCount ? c.v.num - a.v.num || c.v.value! - a.v.value! : (METRICS[m].direction === "higher" ? 1 : -1) * (a.v.value! - c.v.value!)));
      const pretty = (s: string) => s.split(" → ").map((t) => PITCH_TYPE_NAME[t] ?? t).join(" → ");
      const top = read[0];
      const rateTop = [...read].sort((a, c) => c.v.value! - a.v.value!)[0];
      answer.headline = byCount ? `${pretty(top.seq)} has produced the most ${m === "whiff" ? "misses" : m === "chase" ? "chases" : "fouls"} from ${subject}${where}: ${top.v.num} on ${top.v.den} ${METRICS[m].unit} (${fmtValue(m, top.v.value)}).` : `${pretty(top.seq)}: ${fmtMetric(top.v)} ${mLabel(m)} for ${subject}${where}.`;
      if (byCount && rateTop !== top) answer.sentences.push(`The highest rate is ${pretty(rateTop.seq)}: ${fmtMetric(rateTop.v)}.`);
      const total = readMetric(sumRows(rows, metrics), m);
      if (total.value !== null) answer.sentences.push(`On all pitches with ${len === 2 ? "a previous pitch" : "two previous pitches"}: ${fmtMetric(total)}.`);
      answer.notes.push("The statistic is measured on the last pitch. Sequences stay inside one plate appearance and one pitcher, and skip gaps where a pitch is missing.", "This shows order, not cause: pitchers choose sequences for particular counts and hitters.");
      thin(top.v, pretty(top.seq));
      answer.table = { columns: [{ key: "seq", label: "Sequence" }, ...metrics.map((x) => ({ key: x, label: METRICS[x].abbr, metric: x }))], rows: read.slice(0, q.limit ?? 12).map((x) => ({ key: x.seq, label: pretty(x.seq), cells: Object.fromEntries(metrics.map((id) => [id, readMetric(x.r, id)])), drill: len === 2 ? `${drill(f, m)} AND prev_pitch_type || ' → ' || pitch_type = '${x.seq}'` : undefined })) };
      answer.chart = { type: "bars", metric: m, items: read.slice(0, 10).map((x) => ({ label: pretty(x.seq), value: x.v })), reference: refOf("All sequences", total) };
      if (len === 2) answer.match = { where: answer.table.rows[0].drill!, label: pretty(top.seq), unit: "pitch" };
      answer.suggestions = ["Only with two strikes", "Only against lefties", len === 2 ? "Three-pitch sequences with the most whiffs" : "Which sequences get the most chases?"];
      return answer;
    }

    case "combo": {
      const ids = q.combo!.map((c) => c.metric);
      const rows = await byHitter("Every hitter", eff, ids);
      const ok = rows.filter((r) => Number(r.overall_pa) >= minPA && ids.every((m) => readMetric(r, m).den >= minOpp));
      if (ok.length < 4) {
        answer.headline = `Only ${ok.length} hitters qualify, too few to say what is high or low.`;
        return answer;
      }
      const cut = new Map(ids.map((m) => { const v = ok.map((r) => readMetric(r, m).value!).sort((a, b) => a - b); const k = v.length / 2; return [m, v.length % 2 ? v[Math.floor(k)] : (v[k - 1] + v[k]) / 2] as const; }));
      const hit = ok.filter((r) => q.combo!.every((c) => (c.want === "high" ? readMetric(r, c.metric).value! > cut.get(c.metric)! : readMetric(r, c.metric).value! < cut.get(c.metric)!)));
      const what = q.combo!.map((c) => `${c.want} ${mLabel(c.metric)}`).join(" and ");
      const gap = (r: Row) => q.combo!.reduce((s, c) => { const v = ok.map((x) => readMetric(x, c.metric).value!); const mean = v.reduce((a, b) => a + b, 0) / v.length; const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length) || 1; return s + ((c.want === "high" ? 1 : -1) * (readMetric(r, c.metric).value! - mean)) / sd; }, 0);
      hit.sort((a, b) => gap(b) - gap(a));
      answer.headline = hit.length ? `${hit.length} hitter${hit.length === 1 ? " has" : "s have"} ${what}: ${hit.slice(0, 5).map((r) => name(String(r.batter_name))).join(", ")}.` : `No qualified hitter has ${what}.`;
      answer.sentences.push(`High and low mean above and below the middle qualified hitter: ${ids.map((m) => `${mLabel(m)} ${fmtValue(m, cut.get(m)!)}`).join(", ")}.`);
      answer.notes.push(`${ok.length} hitters qualify with ${minPA} PA and at least ${minOpp} opportunities on each statistic.`);
      answer.table = rowsTable((hit.length ? hit : ok).map((r) => ({ r, v: readMetric(r, ids[0]) })), ids);
      if (hit[0]) answer.match = { where: drill({ ...eff, batters: [String(hit[0].batter_name)] }), label: `${poss(lastName(String(hit[0].batter_name)))} pitches`, unit: "pitch" };
      answer.suggestions = hit.slice(0, 2).map((r) => `Tell me about ${name(String(r.batter_name))}`);
      return answer;
    }

    case "strengths": {
      const p = q.players[0];
      const by = SPLIT_SQL[q.splitBy ?? "pitchType"];
      const ids: MetricId[] = ["whiff", "chase", "hard_hit"];
      const b = new Binder();
      const f = { ...eff, batters: undefined };
      const text = `SELECT CAST(${by.sql} AS VARCHAR) AS split, coalesce(batter_name = ${b.v(p)}, FALSE) AS me, ${metricCols(["pitches", ...ids])}
FROM enriched_pitches WHERE ${whereBound(f, b)} AND ${by.sql} IS NOT NULL GROUP BY 1, 2`;
      const rows = await sql("Hitter and teammates by pitch type", text, b.params);
      const keys = [...new Set(rows.map((r) => String(r.split)))].filter((k) => k !== "OT");
      const scored = keys
        .map((k) => {
          const me = rows.find((r) => r.split === k && r.me === true);
          const mates = rows.find((r) => r.split === k && r.me === false);
          if (!me || !mates) return null;
          const parts = ids.map((m) => ({ m, a: readMetric(me, m), b: readMetric(mates, m) })).filter((x) => x.a.den >= minOpp && x.b.den >= 20);
          // Average edge over teammates in percentage points, each measure pointed so that + is better for the hitter.
          return parts.length >= 2 ? { k, me, mates, parts, edge: parts.reduce((s, x) => s + (x.a.value! - x.b.value!) * (METRICS[x.m].direction === "lower" ? -1 : 1), 0) / parts.length } : null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort((a, c) => c.edge - a.edge);
      if (scored.length < 2) {
        answer.headline = `${name(p)} has not seen enough of at least two pitch types to compare them.`;
        answer.sentences.push(`A pitch type needs ${minOpp} chances on at least two of whiff, chase and hard-hit rate.`);
        return answer;
      }
      const best = scored[0];
      const worst = scored.at(-1)!;
      const lab = (k: string) => splitValueLabel(q.splitBy ?? "pitchType", k).toLowerCase();
      const line = (x: typeof best) => x.parts.map((y) => `${mLabel(y.m)} ${fmtValue(y.m, y.a.value)} (teammates ${fmtValue(y.m, y.b.value)})`).join(", ");
      answer.headline = `${poss(name(p))} strongest pitch type is the ${lab(best.k)}; the weakest is the ${lab(worst.k)}.`;
      answer.sentences.push(`Against the ${lab(best.k)}: ${line(best)}.`, `Against the ${lab(worst.k)}: ${line(worst)}.`);
      answer.notes.push("Pitch types are ordered by the average gap to teammates across whiff, chase and hard-hit rate, in points, using only measures with enough chances. It is an ordering, not a grade.");
      answer.table = { columns: [{ key: "split", label: by.label }, { key: "pitches", label: "P", metric: "pitches" }, ...ids.map((m) => ({ key: m, label: METRICS[m].abbr, metric: m })), { key: "edge", label: "Avg gap to teammates" }], rows: scored.map((x) => ({ key: x.k, label: splitValueLabel(q.splitBy ?? "pitchType", x.k), cells: { pitches: readMetric(x.me, "pitches"), ...Object.fromEntries(ids.map((m) => [m, readMetric(x.me, m)])), edge: fmtDiff("chase", x.edge) }, drill: `${drill(scoped([p]))} AND ${by.sql} = '${x.k.replace(/'/g, "''")}'` })) };
      const thinOnes = scored.flatMap((x) => x.parts.filter((y) => !enough(y.a)).map(() => lab(x.k)));
      if (thinOnes.length) answer.warnings.push(`Small samples on: ${[...new Set(thinOnes)].join(", ")}.`);
      answer.match = { where: answer.table.rows.at(-1)!.drill!, label: `${lab(worst.k)}s seen`, unit: "pitch" };
      answer.suggestions = [`What is ${poss(name(p))} whiff rate by count?`, `What sequences produce the most whiffs for ${name(p)}?`, "Only with two strikes"];
      return answer;
    }

    case "search": {
      const f = scoped(q.players);
      const b = new Binder();
      const [r] = await sql("Count of matches", `SELECT count(*) AS n, count(DISTINCT pa_uid) AS pas, count(DISTINCT batter_name) AS hitters FROM enriched_pitches WHERE ${whereBound(f, b)}`, b.params);
      const n = Number(q.searchUnit === "pa" ? r.pas : r.n);
      const unit = q.searchUnit === "pa" ? "plate appearance" : "pitch";
      if (!n) return empty(subject);
      const cond = describeFilter(q.filter).map((d) => d.label).join(", ");
      answer.headline = `${n.toLocaleString()} matching ${n === 1 ? unit : unit === "pitch" ? "pitches" : `${unit}s`}${cond ? `: ${cond}` : ""}.`;
      answer.sentences.push(`${q.players.length ? `All by ${subject}` : `From ${Number(r.hitters)} hitters`}${q.searchUnit === "pa" ? "" : `, in ${Number(r.pas).toLocaleString()} plate appearances`}. Open the list to step through each one.`);
      if (q.filter.kLooking) answer.notes.push("Pitch filters apply to the called third strike itself.");
      if (!q.players.length) {
        const c = new Binder();
        const rows = await sql("Matches by hitter", `SELECT batter_name, count(DISTINCT ${q.searchUnit === "pa" ? "pa_uid" : "pitch_uid"}) AS n FROM enriched_pitches WHERE ${whereBound(f, c)} GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 15`, c.params);
        answer.table = { columns: [{ key: "hitter", label: "Hitter" }, { key: "n", label: q.searchUnit === "pa" ? "PA" : "Pitches" }], rows: rows.map((x) => ({ key: String(x.batter_name), label: name(String(x.batter_name)), hitter: String(x.batter_name), cells: { n: Number(x.n) }, drill: drill({ ...f, batters: [String(x.batter_name)] }) })) };
      }
      answer.chart = { type: "zone", where: drill(f) };
      answer.match = { where: drill(f), label: unit === "pitch" ? "pitches" : "plate appearances", unit: q.searchUnit ?? "pitch" };
      answer.suggestions = q.players.length ? ["Only against lefties", "Only with two strikes"] : ["Only against lefties", "Who strikes out looking the most?"];
      return answer;
    }
  }

  function compareTable(rows: { label: string; hitter?: string; row: Row }[], metrics: MetricId[], d: (hitter?: string) => string): AnswerTable {
    return {
      columns: [{ key: "who", label: "" }, ...metrics.map((m) => ({ key: m, label: METRICS[m].abbr, metric: m }))],
      rows: rows.map((r) => ({ key: r.label, label: r.label, hitter: r.hitter, cells: Object.fromEntries(metrics.map((m) => [m, readMetric(r.row, m)])), drill: r.hitter ? d(r.hitter) : undefined })),
    };
  }
  function rowsTable(rows: { r: Row; v: MetricValue }[], metrics: MetricId[]): AnswerTable {
    return {
      columns: [{ key: "hitter", label: "Hitter" }, ...metrics.map((m) => ({ key: m, label: METRICS[m].abbr, metric: m })), { key: "overall", label: "PA overall" }],
      rows: rows.map(({ r }) => ({ key: String(r.batter_name), label: name(String(r.batter_name)), hitter: String(r.batter_name), cells: { ...Object.fromEntries(metrics.map((m) => [m, readMetric(r, m)])), overall: Number(r.overall_pa) }, drill: drill({ ...eff, batters: [String(r.batter_name)] }, metrics[0]) })),
    };
  }
}

function refOf(label: string, v: MetricValue): { label: string; value: number } | undefined {
  return v.value === null ? undefined : { label, value: v.value };
}
function compareEval(a: Row, b: Row, m: MetricId): number {
  const x = readMetric(a, m).value;
  const y = readMetric(b, m).value;
  return x === null || y === null ? 0 : evaluate(m, x - y);
}
function diffText(a: Row, b: Row, m: MetricId): string {
  const x = readMetric(a, m);
  const y = readMetric(b, m);
  return `${fmtValue(m, x.value)} vs ${fmtValue(m, y.value)}`;
}
function rankItems(rows: Row[], m: MetricId, minPA: number, minOpp: number, me?: string): { label: string; value: MetricValue; highlight?: boolean }[] {
  const all = rows
    .map((r) => ({ p: String(r.batter_name), pa: Number(r.overall_pa), v: readMetric(r, m) }))
    .filter((x) => x.v.value !== null && (x.p === me || (x.pa >= minPA && x.v.den >= minOpp)))
    .sort((a, b) => (METRICS[m].direction === "lower" ? a.v.value! - b.v.value! : b.v.value! - a.v.value!));
  return all.slice(0, 20).map((x) => ({ label: displayName(x.p), value: x.v, highlight: x.p === me }));
}
export function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}
