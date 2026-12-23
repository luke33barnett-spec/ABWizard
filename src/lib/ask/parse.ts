/**
 * Question → AskQuery. Deterministic: an ordered list of phrase rules, each of
 * which consumes the words it understood. Nothing here knows any player name,
 * team roster or statistic; those arrive through AskEnv.
 */
import { COUNTS, displayName, fmtDate, type Count, type PitchGroup, type PitchType } from "@/lib/baseball";
import type { AskEnv, AskQuery, ParseOutcome, PeriodRef, SplitBy } from "@/lib/ask/types";
import { findPlayers, unknownNames, unusedWords } from "@/lib/ask/players";
import { describeFilter, type PitchFilter } from "@/lib/stats/filters";
import { METRICS, type MetricId } from "@/lib/stats/registry";

export const BUNDLES: Record<"discipline" | "contact" | "power" | "results" | "approach", MetricId[]> = {
  discipline: ["chase", "heart_swing", "decision_diff", "zone_swing", "whiff", "bb", "k"],
  contact: ["contact", "zone_contact", "whiff", "two_strike_contact"],
  power: ["hard_hit", "avg_ev", "slg", "iso"],
  results: ["avg", "obp", "slg", "ops", "k", "bb"],
  approach: ["swing", "zone_swing", "chase", "whiff", "contact", "foul"],
};
export const OVERVIEW: MetricId[] = ["ops", "k", "bb", "chase", "whiff", "heart_swing", "hard_hit"];

const NUM_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, "twenty-five": 25, thirty: 30, forty: 40, fifty: 50, sixty: 60, "seventy-five": 75, hundred: 100 };
const N = `(\\d{1,4}|${Object.keys(NUM_WORDS).sort((a, b) => b.length - a.length).join("|")})`;
const toN = (s: string) => NUM_WORDS[s] ?? Number(s);

/** Text with a cursor-free "take this phrase out" operation. */
class Text {
  constructor(public s: string) {}
  take(re: RegExp): RegExpMatchArray | null {
    const m = this.s.match(re);
    if (m) this.s = this.s.slice(0, m.index!) + " ".repeat(m[0].length) + this.s.slice(m.index! + m[0].length);
    return m;
  }
  has(re: RegExp): boolean {
    return re.test(this.s);
  }
}

function normalize(q: string): string {
  return q
    .toLowerCase()
    .replace(/[’‘`]/g, "'").replace(/[“”"]/g, " ").replace(/[–—]/g, "-")
    .replace(/\bvs\.?(?=\s)/g, "versus").replace(/\bv\.?\s(?=(r|l)hp|right|left)/g, "versus ")
    .replace(/%/g, " rate ").replace(/[?!,;:()]/g, " ").replace(/\.(?!\d)/g, " ")
    .replace(/\s+/g, " ").trim();
}

// ---------------------------------------------------------------------------
// Vocabulary. Order matters: longer, more specific phrases first.
// ---------------------------------------------------------------------------
const TYPE_WORDS: [RegExp, { t?: PitchType[]; g?: PitchGroup[] }][] = [
  [/\b(four|4)[- ]?seam(er|ers|s)?( fastballs?)?\b/, { t: ["FF"] }],
  [/\b((two|2)[- ]?seam(er|ers|s)?( fastballs?)?|sinkers?)\b/, { t: ["SI"] }],
  [/\b(cutters?|cut fastballs?)\b/, { t: ["FC"] }],
  [/\bsweepers?\b/, { t: ["ST"] }],
  [/\bsliders?\b/, { t: ["SL"] }],
  [/\b(curve ?balls?|curves?|knuckle[- ]?curves?)\b/, { t: ["CU"] }],
  [/\b(change[- ]?ups?|changes(?= (up|low)))\b/, { t: ["CH"] }],
  [/\b(splitters?|split[- ]?fingers?|splits?(?= (down|low)))\b/, { t: ["FS"] }],
  [/\bknuckle ?balls?\b/, { t: ["KN"] }],
  [/\b(breaking[- ]?(balls?|stuff|pitch(es)?)|breakers|spin(?! rate))\b/, { g: ["Breaking"] }],
  [/\boff[- ]?speed( (pitch(es)?|stuff))?\b/, { g: ["Offspeed"] }],
  [/\b(soft stuff|secondar(y|ies)( pitch(es)?| stuff)?|non[- ]?fastballs?)\b/, { g: ["Breaking", "Offspeed"] }],
  [/\b(heaters?|fast ?balls?|the heat|velo pitches|fbs?)\b/, { g: ["Fastball"] }],
];

const METRIC_WORDS: [RegExp, MetricId][] = [
  [/\bdecision diff(erential)?\b/, "decision_diff"],
  [/\b((zone|in[- ]zone) contact( rate)?|contact( rate)? (on pitches )?(in|inside) the (strike )?zone)\b/, "zone_contact"],
  [/\bz-?contact( rate)?\b/, "zone_contact"],
  [/\b(o-?contact|chase contact)( rate)?\b/, "chase_contact"],
  [/\b(heart[- ]?(zone)? swing( rate)?|heart[- ]zone aggression|swings? at pitches (in|over) the heart( of the (zone|plate))?)\b/, "heart_swing"],
  [/\b(z-?swing|zone swing|in[- ]zone swing)( rate)?\b/, "zone_swing"],
  [/\b(swing(s|ing)?|swung) and (miss(es|ed|ing)?)( rate)?\b/, "whiff"],
  [/\b(expand(s|ed|ing)?( the (strike )?zone)?|fish(es|ed|ing)?|o-?swing( rate)?|(swing(s|ing)?|swung)( rate)? (at |on )?((pitches|balls|stuff) )?(that are )?(outside|out of|off) the (strike )?(zone|plate))\b/, "chase"],
  [/\bchas(e|es|ed|ing|er|ers)( rate)?\b/, "chase"],
  [/\b(whiff(s|ed|ing)?|miss rate|miss(es)?(?! (their|his) first)|swing(s|ing)? through)( rate)?\b/, "whiff"],
  [/\b(freez(e|es|ing)|froze|frozen)( up)?( rate)?\b/, "freeze"],
  [/\b(weak(ly hit)?|soft) contact( rate)?\b/, "weak_contact"],
  [/\b(hard[- ]?hit(s|ting)?( rates?| balls?)?|hits? (the ball |it )?(the )?hard(est)?|hard contact|loud contact)\b/, "hard_hit"],
  [/\b(max(imum)? (exit velo(city)?|ev)|hardest[- ]hit( ball)?)\b/, "max_ev"],
  [/\b((average |avg |mean )?(exit velo(city|s)?|ev)|how hard (does|do) .{0,30}hit)\b/, "avg_ev"],
  [/\b((average |avg )?launch angle)\b/, "avg_la"],
  [/\bsweet[- ]?spot( rate)?\b/, "sweet_spot"],
  [/\b((strikeouts?|punch ?outs?|k'?s?|struck out|strikes? out) looking|looking (strikeouts?|k'?s?)|caught looking|backwards k'?s?|called (third strikes?|strike three))( rate)?\b/, "k_looking"],
  [/\b(strike ?outs?|punch ?outs?|k'?s|k rate|k|struck out|strikes? out|punched out)( rate)?\b/, "k"],
  [/\b(walks?|walked|free passes|free pass|bases on balls|bb)( rate)?\b/, "bb"],
  [/\bcontact( rate)?\b/, "contact"],
  [/\b(isolated power|iso)\b/, "iso"],
  [/\b(ops|on[- ]base plus slugging)\b/, "ops"],
  [/\b(obp|on[- ]base( percentage| rate)?|gets? on base)\b/, "obp"],
  [/\b(slg|slug(ging)?( percentage)?)\b/, "slg"],
  [/\b(batting average|avg|hits? for average)\b/, "avg"],
  [/\b(csw)( rate)?\b/, "csw"],
  [/\bcalled strikes?( rate)?\b/, "called_strike"],
  [/\bfoul(s|ed|ing)?( (off|balls?))?( rate)?\b/, "foul"],
  [/\b(balls? in play|in[- ]play)( rate)?\b/, "in_play"],
  [/\b(zone rate|how often .{0,30}(get|see|sees|gets) strikes)\b/, "zone_seen"],
  [/\b(tak(e|es|ing|en)|took|lay(s|ing)? off|laid off)( rate)?\b/, "take"],
  [/\b(swing(s|ing)?|swung|offer(s|ed|ing)?)( rate)?\b/, "swing"],
  [/\b(aggressive(ness|ly)?|aggression)\b/, "swing"],
  [/\b(plate appearances?|pas?|at[- ]?bats?)\b/, "pa"],
];

const BUNDLE_WORDS: [RegExp, keyof typeof BUNDLES][] = [
  [/\b(plate discipline|swing decisions|discipline|strike[- ]zone judgment)\b/, "discipline"],
  [/\b(contact (ability|skills?|quality)|bat[- ]to[- ]ball)\b/, "contact"],
  [/\b(power( numbers| production)?|damage|impact)\b/, "power"],
  [/\b(slash line|results|production|numbers|stats|statistics|perform(s|ed|ance)?|hit(s|ting)?|do|does|doing|fare|fares)\b/, "results"],
  [/\bapproach\b/, "approach"],
];

const UNSUPPORTED: [RegExp, string, string[]][] = [
  [/\b(barrels?|barrel rate)\b/, "Barrel rate needs a launch-angle and exit-velocity model that is not in this data. Hard-hit rate and sweet-spot rate are the closest measures available.", ["hard-hit rate", "sweet spot rate"]],
  [/\b(x?woba|xba|xslg|wrc\+?|war|run values?|babip)\b/, "That statistic needs league weights or models that are not part of the imported data, so ABWizard does not estimate it.", ["OPS", "ISO"]],
  [/\b(bat speed|swing speed|attack angle|swing length|blast)\b/, "Bat tracking is not in the imported files, so swing speed and swing path cannot be measured.", ["whiff rate", "average exit velocity"]],
  [/\b(era|fip|whip|pitcher'?s stats|our pitchers|our pitching|saves|innings pitched)\b/, "ABWizard analyzes hitters. It does not calculate pitching statistics.", ["whiff rate", "K rate"]],
  [/\b(steal(s|ing)?|stolen bases?|sprint speed|baserunning|fielding|defen[sc]e|defensive|errors? committed|throwing)\b/, "The imported pitch data does not cover baserunning or defense.", ["OPS", "chase rate"]],
  [/\b(predict(ion|ions|ed)?|forecast|project(ion|ions|ed)?|going to (hit|happen)|next (game|week|season)|tomorrow|will (he|she|they|we) (hit|win|be)|draft|start(ing)? lineup|lineup|who should (start|play|bat|hit))\b/, "ABWizard reports what the imported pitches show. It does not predict results or recommend lineups.", ["OPS over the last 50 PA", "chase rate over the last 50 PA"]],
  [/\b(sec|ncaa|national|conference|league|mlb|d1|division) (average|rank(ing|ings)?|percentile|leaders?|norms?)\b/, "Only the players in the imported files are available, so there is no conference or national comparison. Percentiles and averages are within this dataset.", ["chase rate", "OPS"]],
  [/\b(injur(y|ies|ed)|weather|salary|recruit(ing)?|age|height|weight)\b/, "That information is not in the imported pitch data.", ["chase rate", "OPS"]],
];

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MON = MONTHS.map((m) => `${m}|${m.slice(0, 3)}`).join("|") + "|sept";
const monthOf = (s: string) => MONTHS.findIndex((m) => m.startsWith(s.slice(0, 3))) + 1;
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const DATE = `((?:${MON})\\.? \\d{1,2}(?:st|nd|rd|th)?(?:,? \\d{4})?|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?|\\d{4}-\\d{2}-\\d{2})`;

/** A date without a year means its most recent occurrence inside the dataset. */
function parseDay(s: string, env: AskEnv): string | null {
  let y: number | null = null;
  let m: number;
  let d: number;
  const isoM = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const sl = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  const w = s.match(new RegExp(`^(${MON})\\.? (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?$`));
  if (isoM) [y, m, d] = [+isoM[1], +isoM[2], +isoM[3]];
  else if (sl) [m, d, y] = [+sl[1], +sl[2], sl[3] ? (+sl[3] < 100 ? 2000 + +sl[3] : +sl[3]) : null];
  else if (w) [m, d, y] = [monthOf(w[1]), +w[2], w[3] ? +w[3] : null];
  else return null;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  if (y === null) {
    const max = env.maxDate ?? iso(new Date().getFullYear(), 12, 31);
    y = +max.slice(0, 4);
    if (iso(y, m, d) > max) y -= 1;
  }
  return iso(y, m, d);
}

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

function seasonRef(word: string, year: string | undefined, env: AskEnv): PeriodRef | null {
  const c = env.seasons.filter((s) => s.label.toLowerCase().startsWith(word) && (!year || s.label.includes(year.length === 2 ? `20${year}` : year)));
  const s = c.at(-1);
  return s ? { label: s.label, filter: { dateFrom: s.from, dateTo: s.to } } : null;
}

/** Pulls every named period (seasons, user-defined) out of the text, in order. */
function takePeriods(t: Text, env: AskEnv, notes: string[]): PeriodRef[] {
  const hits: { at: number; ref: PeriodRef }[] = [];
  for (const p of env.customPeriods) {
    const at = t.s.indexOf(p.name.toLowerCase());
    if (p.name.length >= 3 && at >= 0) {
      hits.push({ at, ref: { label: p.name, filter: { dateFrom: p.from, dateTo: p.to } } });
      t.s = t.s.replace(p.name.toLowerCase(), " ".repeat(p.name.length));
    }
  }
  let m: RegExpMatchArray | null;
  while ((m = t.take(/\b(?:(?:in|during|from|this|last|the) )*(fall|autumn|spring)(?: season| ball)?(?: (?:of )?'?(\d{4}|\d{2}))?\b/))) {
    const ref = seasonRef(m[1] === "autumn" ? "fall" : m[1], m[2], env);
    if (ref) hits.push({ at: m.index!, ref });
    else notes.push(`There are no games from ${m[1]}${m[2] ? ` ${m[2]}` : ""} in this dataset.`);
  }
  return hits.sort((a, b) => a.at - b.at).map((h) => h.ref);
}

function takeDates(t: Text, env: AskEnv): PitchFilter {
  const f: PitchFilter = {};
  let m: RegExpMatchArray | null;
  if ((m = t.take(new RegExp(`\\b(?:between|from) ${DATE} (?:and|to|through|until|-) ${DATE}\\b`)))) {
    f.dateFrom = parseDay(m[1], env) ?? undefined;
    f.dateTo = parseDay(m[2], env) ?? undefined;
  }
  if ((m = t.take(new RegExp(`\\b(?:since|after|from|starting) ${DATE}(?: on(?:ward)?)?\\b`)))) f.dateFrom = parseDay(m[1], env) ?? undefined;
  if ((m = t.take(new RegExp(`\\b(?:before|until|through|prior to) ${DATE}\\b`)))) {
    const d = parseDay(m[1], env);
    if (d) f.dateTo = /before|prior/.test(m[0]) ? addDays(d, -1) : d;
  }
  if ((m = t.take(new RegExp(`\\bon ${DATE}\\b`)))) {
    const d = parseDay(m[1], env);
    if (d) Object.assign(f, { dateFrom: d, dateTo: d });
  }
  if ((m = t.take(new RegExp(`\\b(in|during|since) (${MON})(?: (\\d{4}))?\\b`)))) {
    const mo = monthOf(m[2]);
    const first = m[3] ? iso(+m[3], mo, 1) : parseDay(`${mo}/1`, env);
    if (first) {
      f.dateFrom = first;
      if (m[1] !== "since") f.dateTo = addDays(mo === 12 ? iso(+first.slice(0, 4) + 1, 1, 1) : iso(+first.slice(0, 4), mo + 1, 1), -1);
    }
  }
  if ((m = t.take(new RegExp(`\\b(?:over |in )?(?:the |his |their )?(?:last|past) ${N}? ?(days?|weeks?|months?)\\b`))) && env.maxDate) {
    const n = m[1] ? toN(m[1]) : 1;
    f.dateFrom = addDays(env.maxDate, -(n * (m[2].startsWith("day") ? 1 : m[2].startsWith("week") ? 7 : 30) - 1));
  }
  return Object.fromEntries(Object.entries(f).filter(([, v]) => v)) as PitchFilter;
}

interface Parts {
  filter: PitchFilter;
  prev?: PitchFilter["prev"];
  /** "vs righties and lefties": a split, not a filter. */
  bothHands: boolean;
}
type LocF = Pick<PitchFilter, "vertical" | "horizontal" | "beyond" | "attackZones" | "inZone">;

function takeLocation(t: Text): LocF {
  const f: LocF = {};
  let m: RegExpMatchArray | null;
  if ((m = t.take(/\b(?:(?:pitches )?(below|under|beneath|above|over)) the (?:strike )?zone\b/))) f.beyond = [/above|over/.test(m[1]) ? "above" : "below"];
  if ((m = t.take(/\b(inside|in|away|outside) off the plate\b/))) f.beyond = [...(f.beyond ?? []), /in/.test(m[1]) ? "inside" : "outside"];
  if ((m = t.take(/\b(low|down|up|high|elevated|middle)(?:[- ]and[- ]|[- ]&[- ]|[- ])(in(?:side)?|away|outside|middle)\b(?! the zone)/))) {
    f.vertical = [/low|down/.test(m[1]) ? "Down" : m[1] === "middle" ? "Middle" : "Up"];
    f.horizontal = [/^in/.test(m[2]) ? "In" : m[2] === "middle" ? "Middle" : "Away"];
  }
  if (t.take(/\b(?:(?:in|over|down|at) )?(?:the )?(?:heart|middle)(?: of| part of)? the (?:zone|plate|strike zone)\b/) || t.take(/\b(?:in |over )?the heart\b|\bheart(?:[- ]zone)?(?= pitches| of| fastballs| breaking| balls)|\bmeatballs?\b/)) f.attackZones = ["Heart"];
  if (t.take(/\b(?:on |at )?(?:the )?(?:shadow(?: zone)?|edges?|corners?|black)(?: of the (?:zone|plate))?\b/)) f.attackZones = ["Shadow"];
  if (t.take(/\bwaste (?:zone|pitches)\b/)) f.attackZones = ["Waste"];
  if (t.take(/\b(?:outside|out of|off) the (?:strike )?(?:zone|plate)\b|\bnon-?strikes\b|\bout[- ]of[- ]zone\b/)) f.inZone = false;
  else if (t.take(/\b(?:in|inside|within) the (?:strike )?zone\b|\bin[- ]zone\b|\bhittable (?:pitches|strikes)\b/)) f.inZone = true;
  if (!f.vertical) {
    if (t.take(/\b(?:elevated|up in the zone|high (?=fastballs|heaters|breaking|sliders|curve|pitches|change|strikes|heat|cutters|sinkers))\b ?/) || t.take(/(?<=balls|heaters|sliders|cutters|sinkers|seamers|pitches|changeups|curves|heat) up\b/)) f.vertical = ["Up"];
    else if (t.take(/\b(?:down in the zone|low (?=fastballs|heaters|breaking|sliders|curve|pitches|change|strikes|splitters|offspeed|cutters|sinkers))\b ?/) || t.take(/(?<=balls|heaters|sliders|cutters|sinkers|seamers|pitches|changeups|curves|splitters) (?:down|low)\b/)) f.vertical = ["Down"];
  }
  if (!f.horizontal && !f.beyond?.length) {
    if (t.take(/\b(?:inside|in on (?:his|the) hands)(?! the)\b/)) f.horizontal = ["In"];
    else if (t.take(/\b(?:away|outside|outer half)(?! the)\b/)) f.horizontal = ["Away"];
  }
  return f;
}

function takeTypes(t: Text): { pitchTypes?: PitchType[]; pitchGroups?: PitchGroup[] } {
  const types = new Set<PitchType>();
  const groups = new Set<PitchGroup>();
  for (const [re, v] of TYPE_WORDS)
    while (t.take(re)) {
      v.t?.forEach((x) => types.add(x));
      v.g?.forEach((x) => groups.add(x));
    }
  return { ...(types.size ? { pitchTypes: [...types] } : {}), ...(groups.size ? { pitchGroups: [...groups] } : {}) };
}

function takeFilters(t: Text, env: AskEnv): Parts {
  const f: PitchFilter = {};
  let m: RegExpMatchArray | null;
  let prev: PitchFilter["prev"];

  // "…after an elevated fastball": the pitch before.
  if ((m = t.take(/\b(?:(?:right |immediately )?(?:after|following)|(?:when )?(?:preceded|set up) by)(?: (?:he )?(?:see(?:s|ing)|swing(?:s|ing) (?:through|at)|tak(?:es|ing)))?(?: an?| the)? ((?:(?!\b(?:with|in|against|versus|over|since|and|what|how|on|who)\b)[a-z0-9-]+ ?){1,4}?(?:and (?:in|away) ?)?)(?=$|\s(?:with|in|against|versus|over|since|on|who|what|how)\b)/))) {
    const inner = new Text(` ${m[1]} `);
    const types = takeTypes(inner);
    const loc = takeLocation(new Text(` ${m[1].replace(/\bhigh\b/, "elevated")} pitches `));
    if (types.pitchTypes || types.pitchGroups || loc.vertical || loc.horizontal) prev = { ...types, ...(loc.vertical ? { vertical: loc.vertical } : {}), ...(loc.horizontal ? { horizontal: loc.horizontal } : {}) };
  }

  Object.assign(f, takeDates(t, env));
  if ((m = t.take(new RegExp(`\\b(?:over |in |during |through )?(?:(?:the|his|her|their|each hitter's) )*(?:last|past|most recent|previous) ${N} ?(?:-| )?(pas?|plate appearances?|at[- ]?bats?|abs?|games?)\\b`)))) {
    if (m[2].startsWith("game")) f.lastGames = toN(m[1]);
    else f.lastPA = toN(m[1]);
  }

  // Velocity
  if ((m = t.take(/\b(?:between |from )?(\d{2,3}(?:\.\d)?) ?(?:-|to|and) ?(\d{2,3}(?:\.\d)?) ?(?:mph|miles per hour)\b/))) Object.assign(f, { veloMin: Math.min(+m[1], +m[2]), veloMax: Math.max(+m[1], +m[2]) });
  else if ((m = t.take(/\b(?:at least|minimum(?: of)?) (\d{2,3}(?:\.\d)?) ?(?:mph|miles per hour)\b|\b(\d{2,3}(?:\.\d)?) ?(?:\+(?: ?mph)?|(?:mph )?(?:or|and) (?:harder|faster|above|up|better|higher)|mph\+)/)) && +(m[1] ?? m[2]) >= 60 && +(m[1] ?? m[2]) <= 110) f.veloMin = +(m[1] ?? m[2]);
  else if ((m = t.take(/\b(?:over|above|faster than|harder than|more than|exceeding|north of) (\d{2,3}(?:\.\d)?)(?: ?(?:mph|miles per hour))?\b(?! ?(?:pa|plate|pitches|swings|at|games))/)) && +m[1] >= 60 && +m[1] <= 110) f.veloOver = +m[1];
  else if ((m = t.take(/\b(?:under|below|slower than|less than) (\d{2,3}(?:\.\d)?)(?: ?(?:mph|miles per hour))?\b(?! ?(?:pa|plate|pitches|swings|at|games))/)) && +m[1] >= 60 && +m[1] <= 110) f.veloUnder = +m[1];
  else if ((m = t.take(/\b(?:at|sitting) (\d{2,3}) ?mph\b/))) Object.assign(f, { veloMin: +m[1] - 0.5, veloMax: +m[1] + 0.4 });

  // Counts
  const counts = new Set<Count>();
  while ((m = t.take(/\b([0-3]) ?- ?([0-2])\b(?! ?mph)(?: counts?)?/))) counts.add(`${m[1]}-${m[2]}` as Count);
  if (t.take(/\b(?:in |with |on )?(?:a )?full[- ]counts?\b/)) counts.add("3-2");
  if (t.take(/\b(?:on |at )?(?:the |his )?(?:first|1st)[- ]pitch(?:es)?\b/)) counts.add("0-0");
  if (counts.size) f.counts = COUNTS.filter((c) => counts.has(c));
  if (t.take(/\b(?:with |in )?(?:two|2)[- ]?(?:strikes?|k)(?: counts?| situations?| pitch(?:es)?)?\b/)) f.twoStrikes = true;
  const buckets: PitchFilter["buckets"] = [];
  if (t.take(/\b(?:when |while |if )?(?:he(?:'s| is) |they(?:'re| are) )?(?:in )?(?:ahead(?: in the count)?|hitter'?s'? counts?|(?:advantage|damage|favorable) counts?)(?: counts?)?\b/)) buckets.push("Hitter Ahead");
  if (t.take(/\b(?:when |while |if )?(?:he(?:'s| is) |they(?:'re| are) )?(?:in )?(?:behind(?: in the count)?|pitcher'?s'? counts?|unfavorable counts?)(?: counts?)?\b/)) buckets.push("Pitcher Ahead");
  if (t.take(/\b(?:in )?even counts?\b/)) buckets.push("Even");
  if (buckets.length) f.buckets = buckets;

  // Hands
  if (t.take(/\b(?:as a |batting |hitting |from the )(?:right[- ]?hand(?:ed)?(?: (?:hitter|batter))?|righty|right side)\b|\bright[- ]handed (?:hitters?|batters?)\b/)) f.batterSide = "R";
  if (t.take(/\b(?:as a |batting |hitting |from the )(?:left[- ]?hand(?:ed)?(?: (?:hitter|batter))?|lefty|left side)\b|\bleft[- ]handed (?:hitters?|batters?)\b/)) f.batterSide = "L";
  const R = /\b(?:against |versus |facing |vs |from |only )?(?:rhps?|right(?:ies|y|-?handers?)|right[- ]?hand(?:ed)? (?:pitch(?:ing|ers?)|arms?)|right[- ]handed)\b/;
  const L = /\b(?:against |versus |facing |vs |from |only )?(?:lhps?|left(?:ies|y|-?handers?)|left[- ]?hand(?:ed)? (?:pitch(?:ing|ers?)|arms?)|left[- ]handed|southpaws?)\b/;
  const r = t.take(R);
  const l = t.take(L);
  if (r && !l) f.pitcherHand = "R";
  if (l && !r) f.pitcherHand = "L";
  const bothHands = Boolean(l && r);

  // Situation
  if (t.take(/\b(?:with )?(?:runners? in scoring position|risp|men in scoring position)\b/)) f.risp = true;
  if ((m = t.take(/\bwith (no(?:body)?|zero|0|one|1|two|2) outs?\b/))) f.outs = ({ no: 0, nobody: 0, zero: 0, "0": 0, one: 1, "1": 1, two: 2, "2": 2 } as const)[m[1] as "no"];
  return { filter: f, prev, bothHands };
}

const SPLITS: [RegExp, SplitBy][] = [
  [/\b(?:by|per|each|every|which|what) (?:pitch )?(?:famil(?:y|ies)|group|category)\b/, "pitchFamily"],
  [/\b(?:by|per|for each|which|what(?: are)?)(?: (?:his|this hitter'?s?|kinds? of|types? of|other))* (?:pitch(?:es)?(?: types?)?)\b(?! (?:should|did|appearances?))|\bpitch types?\b|\bwhat (?:pitch|type)\b/, "pitchType"],
  [/\b(?:by|per|for each|in which|in what|which|what) (?:the )?counts?\b/, "count"],
  [/\b(?:by|per) (?:count (?:group|leverage|type))\b/, "countGroup"],
  [/\b(?:by|per) (?:pitcher )?(?:hand(?:edness)?|platoon)\b|\bplatoon splits?\b|\blefties (?:and|versus) righties\b|\brighties (?:and|versus) lefties\b/, "hand"],
  [/\b(?:by|per) (?:attack )?zones?\b/, "attackZone"],
  [/\b(?:by|per|which|what) (?:location|locations|part of the (?:zone|plate))\b|^where\b|\bwhere (?:does|do|is|in)\b/, "location"],
  [/\b(?:by|per|which|what) (?:velo(?:city)?(?: bands?| range)?|speeds?)\b/, "velocity"],
  [/\b(?:by|per) (?:season|period|semester)\b/, "season"],
  [/\b(?:by|per) outs?\b/, "outs"],
];

const TEAM_WORDS = /\b(?:the |our )?(?:alabama(?:'s)?|bama(?:'s)?|crimson tide|tide|team(?:'s| as a whole)?|roster|lineup|club|we|our(?: (?:hitters?|guys|offense|team))?|as a team|teammates?|everyone|everybody|(?:rest|others?) of the team)\b/;
const PRONOUN_ONE = /\b(?:he|him|his|she|her|this (?:hitter|player|batter|guy|kid)(?:'s)?|(?:the )?selected (?:hitter|player|batter)(?:'s)?|that (?:hitter|player|guy)(?:'s)?)\b/;
const PRONOUN_THEY = /\b(?:they|them|their)\b/;

/** Metrics in the order the user wrote them. `at` collects positions so early and late passes interleave correctly. */
function takeMetrics(t: Text, rules = METRIC_WORDS, at = new Map<MetricId, number>()): MetricId[] {
  for (const [re, id] of rules) {
    const m = t.take(re);
    if (m && !at.has(id)) at.set(id, m.index!);
  }
  return [...at.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id);
}

const TYPE_FIELDS = ["pitchTypes", "pitchGroups"] as const;
const COUNT_FIELDS = ["counts", "buckets", "twoStrikes"] as const;
const LOC_FIELDS = ["vertical", "horizontal", "beyond", "attackZones", "inZone"] as const;
const VELO_FIELDS = ["veloMin", "veloMax", "veloOver", "veloUnder"] as const;
const DATE_FIELDS = ["dateFrom", "dateTo", "lastPA", "lastGames", "paRange", "gameRange"] as const;
/** New values replace old ones of the same kind (a new pitch type replaces the old pitch type), others stay. */
export function refineFilter(old: PitchFilter, next: PitchFilter): PitchFilter {
  const out: PitchFilter = { ...old };
  for (const g of [TYPE_FIELDS, COUNT_FIELDS, LOC_FIELDS, VELO_FIELDS, DATE_FIELDS])
    if (g.some((k) => next[k] !== undefined)) for (const k of g) delete out[k];
  return { ...out, ...next };
}

const nameRe = (w: string) => new RegExp(`${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}('s)?`, "i");
const has = (o: object) => Object.values(o).some((v) => v !== undefined);

export interface ParseOptions {
  previous?: AskQuery | null;
}

export function parseQuestion(question: string, env: AskEnv, opts: ParseOptions = {}): ParseOutcome {
  const raw = question.trim().slice(0, 400);
  const ask = (label: string, q = label) => ({ label, question: q });
  if (!raw) return { status: "clarify", prompt: "Type a question about your hitters.", options: [], partial: {} };

  const who = findPlayers(raw, env.players);
  const notes = [...who.notes];
  const norm = normalize(who.rest);
  const t = new Text(` ${norm} `);
  const full = ` ${norm} `;
  const prev = opts.previous ?? null;

  if (who.ambiguous.length) {
    const a = who.ambiguous[0];
    return {
      status: "choose_player", prompt: `More than one hitter matches “${a.text}”. Which one?`, partial: {},
      options: a.options.map((o) => ask(displayName(o), raw.replace(new RegExp(a.text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), displayName(o)))),
    };
  }

  for (const [re, why, alts] of UNSUPPORTED) {
    if (!re.test(full)) continue;
    const s = who.players[0] ? `${displayName(who.players[0])}'s` : "the team's";
    return { status: "unsupported", prompt: why, options: alts.map((m) => ask(`What is ${s} ${m}?`)), partial: { players: who.players } };
  }

  // ---- minimum samples (before counts and velocity, which also use numbers) ----
  let minimumOverallPA: number | undefined;
  let minimumOpportunities: number | undefined;
  let m = t.take(new RegExp(`\\b(?:with |and |who have |having )?(?:at least|a minimum of|minimum(?: of)?|min(?: of)?|more than|over|with) ${N}\\+? ?(pas?|plate appearances?|at[- ]?bats?|abs?|pitches|swings|balls in play|opportunities|chances)\\b`)) ?? t.take(new RegExp(`\\b(?:with )?${N}(?:\\+| or more) ?(pas?|plate appearances?|at[- ]?bats?|abs?|pitches|swings|balls in play|opportunities|chances)\\b`));
  if (m) {
    if (/^(pa|plate|at|ab)/.test(m[2])) minimumOverallPA = toN(m[1]);
    else minimumOpportunities = toN(m[1]);
  }
  let limit: number | undefined;
  if ((m = t.take(new RegExp(`\\b(?:top|bottom|best|worst) ${N}\\b`)) ?? t.take(new RegExp(`\\b${N} (?=(?:hitters?|players?|batters?|guys) )`)))) limit = Math.min(50, Math.max(1, toN(m[1])));

  // ---- windows for improvement questions ----
  let window: number | undefined;
  const improving = /\b(improv(?:e|ed|es|ing|ement)|gotten (?:better|worse)|getting (?:better|worse)|declin(?:e|ed|ing)|regress(?:ed|ing)|trending (?:up|down)|cut (?:down|back)|lowered|raised|changed the most)\b/.test(full);
  if ((m = t.take(new RegExp(`\\b(?:over |in |during )?(?:(?:the|his|her|their) )*(?:last|past|most recent) ${N} ?(?:pas?|plate appearances?|at[- ]?bats?|abs?) (?:compared (?:with|to)|versus|against|to|than|and) (?:(?:the|his|her|their) )*(?:previous|prior|preceding)(?: ${N})?(?: (?:pas?|plate appearances?|at[- ]?bats?|abs?))?`)))) window = toN(m[1]);

  // ---- periods ----
  const periods = takePeriods(t, env, notes);
  if (/\bfirst half\b.*\bsecond half\b/.test(full) && env.minDate && env.maxDate) {
    t.take(/\bfirst half\b/);
    t.take(/\bsecond half\b(?: of the (?:season|year))?/);
    const mid = addDays(env.minDate, Math.floor((Date.parse(env.maxDate) - Date.parse(env.minDate)) / 864e5 / 2));
    periods.push({ label: `${fmtDate(env.minDate)} – ${fmtDate(mid)}`, filter: { dateFrom: env.minDate, dateTo: mid } }, { label: `${fmtDate(addDays(mid, 1))} – ${fmtDate(env.maxDate)}`, filter: { dateFrom: addDays(mid, 1), dateTo: env.maxDate } });
  }
  if (/\bbefore and after\b/.test(full) && (m = t.take(new RegExp(`\\bbefore and after ${DATE}`)))) {
    const d = parseDay(m[1], env);
    if (d) periods.push({ label: `before ${fmtDate(d)}`, filter: { dateTo: addDays(d, -1) } }, { label: `from ${fmtDate(d)}`, filter: { dateFrom: d } });
  }

  const absent = notes.find((n) => n.startsWith("There are no games from"));
  if (absent) return { status: "clarify", prompt: absent, partial: {}, options: env.seasons.map((s) => ask(s.label, `What is the team's OPS in ${s.label}?`)) };

  // ---- sequences like "fastball then slider" ----
  const wantsSequence = /\b(sequences?|sequencing|pitch (?:pairs?|combos?|combinations?)|combos?|back[- ]to[- ]back|set[- ]?ups?|two[- ]pitch|2[- ]pitch|three[- ]pitch|3[- ]pitch|in a row)\b/.test(full);
  const sequenceLength: 2 | 3 = /\b(three|3)[- ]pitch\b|\bthree .{0,20}in a row\b|\b3\+? .{0,20}in a row\b/.test(full) ? 3 : 2;
  if (wantsSequence) while (t.take(/\b((?:two|2|three|3)[- ]pitch|sequences?|sequencing|pitch (?:pairs?|combos?|combinations?)|combos?|set[- ]?ups?|back[- ]to[- ]back)\b/)) void 0;

  // Phrases that would otherwise be read as a location or as "strikes".
  t.take(/\bup and down\b/);
  const looksForStrikes = /\b(first|1st)[- ]pitch strikes\b/.test(full);

  // ---- search ----
  const search = /\b(?:show|list|find|pull up|give|see|view)\b(?: me)?\b.*\b(plate appearances?|pas?|at[- ]?bats?|pitch(?:es)?|swings?|strikeouts?|home runs?|homers?|hits|walks|whiffs|takes)\b/.exec(full);

  // "take/took a pitch in the zone" is a freeze only when no other metric is named.
  const chaseWords = /\b(?:swing(?:s|ing)?|swung)(?: rate)?(?: \w+){0,3} (?:outside|out of|off) the (?:strike )?(?:zone|plate)\b/.test(full);
  const comboM = [...full.matchAll(/\b(high|low|strong|weak|good|poor|big|above[- ]average|below[- ]average)\b(?= [a-z- ]{0,14}(?:rate|rates|contact|chase|whiff|hit|power|velo|discipline|walk|strikeout|swing|ops))/g)];

  let combo: AskQuery["combo"];
  if (comboM.length >= 2) {
    combo = comboM.slice(0, 3).map((c, i) => {
      const seg = new Text(` ${full.slice(c.index!, comboM[i + 1]?.index ?? undefined)} `);
      seg.take(/^ (high|low|strong|weak|good|poor|big|above[- ]average|below[- ]average)/);
      const id = takeMetrics(seg)[0];
      if (!id) return null;
      const quality = /strong|good|weak|poor/.test(c[1]);
      const up = /high|big|above/.test(c[1]) || (quality && /strong|good/.test(c[1]) === (METRICS[id].direction !== "lower"));
      return { metric: id, want: up ? ("high" as const) : ("low" as const) };
    }).filter((x): x is NonNullable<typeof x> => x !== null);
    if (combo.length < 2) combo = undefined;
  }

  // ---- metrics whose wording contains location words go before the location rules ----
  const at = new Map<MetricId, number>();
  takeMetrics(t, METRIC_WORDS.slice(0, 9), at);
  if (chaseWords && !at.has("chase")) at.set("chase", full.search(/\bsw[iu]ng/));
  if (at.has("chase")) t.take(/\b(?:swing(?:s|ing)?|swung)\b/);

  const { filter: found, prev: after, bothHands } = takeFilters(t, env);
  const filter: PitchFilter = { ...found };
  if (after) filter.prev = after;
  // Location adverbs: "chase the most up" must not capture "freeze up", already removed as a metric above.
  const freezeEarly = t.take(/\b(freez(?:e|es|ing)|froze|frozen)(?: up)?(?: rate)?\b/);
  if (freezeEarly) at.set("freeze", freezeEarly.index!);
  const splitHit = SPLITS.find(([re]) => t.has(re));
  const askLocation = splitHit?.[1] === "location";
  if (!askLocation || t.has(/\bzone\b|\bplate\b/)) Object.assign(filter, takeLocation(t));
  Object.assign(filter, takeTypes(t)); // after location: "fastballs up" needs the noun in place
  if (looksForStrikes || t.take(/\b(?:at |on )?(?:hittable )?strikes\b(?! ?out)/)) filter.inZone = true;

  const splitBy: SplitBy | undefined = bothHands ? "hand" : splitHit && !(search && splitHit[1] === "pitchType") ? splitHit[1] : undefined;
  if (splitHit) t.take(splitHit[0]);
  if (improving) t.take(/\b(cut (?:down|back)(?: on)?|lowered|raised)\b/);
  let metrics = takeMetrics(t, METRIC_WORDS, at);
  if (improving) metrics = metrics.map((x) => (x === "take" ? "chase" : x)); // "getting better at laying off" is about chasing less
  const paWord = metrics.includes("pa");
  if (metrics.length > 1) metrics = metrics.filter((x) => x !== "pa");
  if (metrics.length === 1 && metrics[0] === "pa" && !/\bhow many\b/.test(full)) metrics = [];
  // A take in the zone is the freeze rate; a chase is already out of the zone.
  if (metrics.includes("take") && filter.inZone === true && !filter.attackZones) metrics = metrics.map((x) => (x === "take" ? "freeze" : x));
  if (metrics.includes("chase") && metrics.includes("swing")) metrics = metrics.filter((x) => x !== "swing");
  if (metrics.includes("chase") && filter.inZone === false) delete filter.inZone;
  if (metrics.includes("swing") && filter.inZone === false && metrics.length === 1) {
    metrics = ["chase"];
    delete filter.inZone;
  }
  if ((metrics.includes("freeze") || metrics.includes("zone_contact") || metrics.includes("zone_swing")) && filter.inZone === true) delete filter.inZone;
  const teamWord = TEAM_WORDS.test(full);
  const isWho = /\b(who|whose|which (?:of our |alabama )?(?:hitters?|players?|batters?|guys?|ones?)|what (?:hitters?|players?|batters?)|leaders?|leaderboard|rank(?:ed|ing|ings)?|anyone|(?:best|worst|top|toughest) (?:hitters?|players?|batters?|guys?))\b/.test(full) || limit !== undefined;

  let bundle: keyof typeof BUNDLES | null = null;
  const strengthsAsk = /\b(strengths?|weakness(?:es)?|vulnerab\w*|exploit|good at|bad at|strongest|weakest|struggles?|trouble|best and worst)\b/.test(full) && !isWho;
  for (const [re, b] of BUNDLE_WORDS) if (!metrics.length && !strengthsAsk && t.take(re)) { bundle = b; break; }
  if (bundle) metrics = BUNDLES[bundle];
  // "How does he do against sliders / in 2-0 counts" is about swings there, not only at-bats that ended there.
  const pitchLevel = Boolean(filter.pitchTypes || filter.pitchGroups || filter.counts || filter.buckets || filter.twoStrikes || filter.vertical || filter.horizontal || filter.attackZones || filter.beyond || filter.inZone !== undefined || filter.prev);
  if (bundle === "results" && pitchLevel) metrics = ["swing", "chase", "whiff", "hard_hit", "slg"];
  if (bundle === "results" && !pitchLevel) metrics = ["ops", "avg", "obp", "slg", "k", "bb"];

  const pronoun = PRONOUN_ONE.test(full) || (PRONOUN_THEY.test(full) && !isWho && !teamWord);

  // ---- follow-up? ----
  const opener = /^ (?:and |ok(?:ay)? |now |so |then )*(?:what about|how about|and|only|just|but|now|same|what if|compare (?:him|her|them|that|it|this|to|with)|versus|against|with|in|on|for|show|by|last|over|since|vs)\b/.test(full);
  const complete = (metrics.length > 0 || improving || wantsSequence || bundle) && (who.players.length > 0 || isWho || teamWord);
  // "his whiff rate" after a team ranking names one hitter, so it is a new question about him, not another ranking.
  const oneHitter = PRONOUN_ONE.test(full) && !who.players.length && !prev?.players.length && metrics.length > 0;
  const followUp = Boolean(prev) && !oneHitter && !search && (!complete || (opener && !isWho)) && !/\b(report|difference between|define|mean)\b/.test(full) && (has(filter) || metrics.length > 0 || who.players.length > 0 || periods.length > 0 || splitBy !== undefined || (teamWord && opener));

  let players = who.players;
  if (!players.length && pronoun && !followUp && !isWho) {
    const p = prev?.players[0] ?? env.selected;
    if (p) players = [p];
    else return { status: "clarify", prompt: "Which hitter do you mean? Open a hitter's profile or name them in the question.", partial: { metrics, filter }, options: env.players.filter((e) => e.ours).slice(0, 6).map((e) => ask(displayName(e.name), `${displayName(e.name)}: ${raw}`)) };
  }

  // Words nothing understood. If the question would otherwise quietly become about the team or the previous hitter, ask instead of guessing.
  const leftover = unusedWords(t.s);
  if (leftover.length && !players.length && !teamWord && !isWho && !search && (followUp ? !pronoun : metrics.length > 0)) {
    const w = leftover.join(" ");
    return { status: "clarify", prompt: `I did not recognize “${w}”. If that is a hitter, no one by that name is in the imported data.`, partial: { metrics, filter }, options: [ask("Answer for the whole team", raw.replace(nameRe(leftover[0]), (_, p: string | undefined) => `the team${p ?? ""}`)), ...env.players.filter((e) => e.ours).slice(0, 5).map((e) => ask(displayName(e.name), raw.replace(nameRe(leftover[0]), (_, p: string | undefined) => `${displayName(e.name)}${p ?? ""}`)))] };
  }
  if (leftover.length) notes.push(`I did not understand “${leftover.join(" ")}”, so this answer does not take it into account.`);
  const strangers = who.players.length ? [] : unknownNames(who.rest).filter((n) => !env.customPeriods.some((p) => p.name.toLowerCase().includes(n.toLowerCase())));
  if (strangers.length && !followUp && !isWho) {
    const s = strangers.join(" ");
    return { status: "clarify", prompt: `No hitter named “${s}” is in the imported data.`, partial: { metrics, filter }, options: env.players.filter((e) => e.ours).slice(0, 6).map((e) => ask(displayName(e.name), raw.replace(new RegExp(strangers.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+")), displayName(e.name)))) };
  }

  const base = {
    ...(minimumOverallPA !== undefined ? { minimumOverallPA } : {}), ...(minimumOpportunities !== undefined ? { minimumOpportunities } : {}), ...(limit !== undefined ? { limit } : {}),
  };
  const ok = (q: Omit<AskQuery, "filter"> & { filter?: PitchFilter }, fu = false): ParseOutcome => ({ status: "ok", query: { filter, ...base, ...q }, notes, followUp: fu });
  if (periods.length === 1) Object.assign(filter, periods[0].filter);

  if (followUp && prev) {
    const f = refineFilter(prev.filter, filter);
    const comparing = /\b(compare|versus|to|with|and)\b/.test(full) && who.players.length > 0 && !/^ (?:what|how) about /.test(full);
    const people = comparing ? [...new Set([...prev.players, ...who.players])].slice(0, 4) : who.players.length ? who.players : prev.players;
    let intent = prev.intent;
    if (comparing && people.length > 1) intent = "compare";
    else if (teamWord && /\b(compare|versus|to|against)\b/.test(full) && people.length === 1) intent = "vs_team";
    else if (periods.length >= 2) intent = "periods";
    else if (splitBy) intent = "split";
    else if (who.players.length && ["leaderboard", "combo", "compare", "definition"].includes(prev.intent)) intent = "stat";
    else if (["definition", "summary", "strengths"].includes(prev.intent) || (metrics.length && ["search", "sequence", "context"].includes(prev.intent))) intent = people.length > 1 ? "compare" : "stat";
    else if (prev.intent === "compare" && people.length < 2) intent = "stat";
    return ok({ ...prev, ...base, intent, players: people, metrics: metrics.length ? metrics : prev.metrics.length ? prev.metrics : OVERVIEW, filter: f, ...(splitBy ? { splitBy } : {}), ...(periods.length >= 2 ? { periods: [periods[0], periods[1]] } : {}) }, true);
  }

  // ---- intents, most specific first ----
  const quality = /\b(best|better|strongest|worst|weakest|struggles?|trouble|toughest)\b/.exec(full)?.[1];
  const lowWord = /\b(lowest|least|fewest|less|smallest|rarely|worst)\b/.test(full);
  const highWord = /\b(highest|most|more|often|frequently|biggest|largest|leads?|leaders?|best|top)\b/.test(full);
  const one = metrics[0];
  const sort: "ascending" | "descending" = quality && one && METRICS[one].direction !== "neutral" && !/\b(most|least|highest|lowest|fewest)\b/.test(full)
    ? (/best|better|strongest/.test(quality) === (METRICS[one].direction === "higher") ? "descending" : "ascending")
    : lowWord ? "ascending" : "descending";

  const definitional = /^ (?:what(?:'s| is| are| does)|define|explain|how (?:is|are|do you|does abwizard)|tell me what|meaning of|definition of)\b/.test(full) && !players.length && !teamWord && !isWho && !has(filter) && !splitBy;
  if (metrics.length && !bundle && (/\b(difference between|differ from|different from)\b/.test(full) || (definitional && (/\b(mean|means|define|definition|calculat|defined|computed|work)/.test(full) || /^ (?:what(?:'s| is)|define|explain) (?:an? )?(?!the )/.test(full)))))
    return ok({ intent: "definition", metrics, players: [], filter: {} });
  if (/\b(methodology|how do(?:es)? (?:this|abwizard|the app) (?:calculate|work)|glossary)\b/.test(full)) return ok({ intent: "definition", metrics: [], players: [], filter: {} });

  if (/\b(scouting report|report|scout|overview|summar(?:y|ize)|break ?down|tell me about|rundown|profile)\b/.test(full) && !splitBy && (players.length || pronoun || (!metrics.length && !teamWord))) {
    const p = players[0] ?? env.selected ?? prev?.players[0];
    if (!p) return { status: "clarify", prompt: "Which hitter should the report cover?", partial: {}, options: env.players.filter((e) => e.ours).slice(0, 8).map((e) => ask(displayName(e.name), `Generate a scouting report for ${displayName(e.name)}`)) };
    return ok({ intent: "summary", metrics: OVERVIEW, players: [p] });
  }

  if (search && !isWho && (metrics.length || paWord || has(filter) || /\b(home runs?|homers?|doubles?|hits)\b/.test(full)) && !/\brates?\b|\bhow (?:often|many)\b/.test(full)) {
    const s: PitchFilter = { ...filter };
    const kl = metrics.includes("k_looking");
    if (kl) Object.assign(s, { kLooking: true, terminal: true });
    else if (metrics.includes("k")) Object.assign(s, { paResults: ["Strikeout"], terminal: true });
    else if (metrics.includes("bb")) Object.assign(s, { paResults: ["Walk"], terminal: true });
    else if (/\b(home runs?|homers?)\b/.test(full)) Object.assign(s, { paResults: ["HomeRun"], terminal: true });
    else if (/\bdoubles?\b/.test(full)) Object.assign(s, { paResults: ["Double"], terminal: true });
    else if (/\bhits\b/.test(full)) Object.assign(s, { paResults: ["Single", "Double", "Triple", "HomeRun"], terminal: true });
    if (metrics.includes("whiff")) s.calls = ["StrikeSwinging"];
    if (metrics.includes("chase")) Object.assign(s, { inZone: false, swing: true });
    if (metrics.includes("freeze")) Object.assign(s, { inZone: true, swing: false });
    if (metrics.includes("take")) s.swing = false;
    if (metrics.includes("swing")) s.swing = true;
    if (metrics.includes("hard_hit")) s.hardHit = true;
    if (metrics.includes("foul")) s.calls = ["FoulBall"];
    if (metrics.includes("called_strike")) s.calls = ["StrikeCalled"];
    if (wantsSequence && /\bin a row\b|\bback[- ]to[- ]back\b/.test(full) && (s.pitchTypes || s.pitchGroups)) return ok({ intent: "sequence", metrics: ["swing", "chase", "whiff", "hard_hit"], players, sequenceLength });
    return ok({ intent: "search", metrics: [], players, filter: s, searchUnit: paWord || s.terminal ? "pa" : "pitch" });
  }

  if (wantsSequence) return ok({ intent: "sequence", metrics: metrics.length ? metrics : ["whiff"], players, sequenceLength });
  if (combo) return ok({ intent: "combo", metrics: combo.map((c) => c.metric), players: [], combo });
  if (improving || window) {
    const ids: MetricId[] = metrics.length ? metrics : ["chase", "whiff", "hard_hit", "k", "bb"];
    if (filter.lastPA) {
      window = filter.lastPA;
      delete filter.lastPA;
    }
    const worse = /\b(worse|declin|regress)/.test(full);
    return ok({ intent: "improvement", metrics: players.length ? ids : ids.slice(0, 1), players, window: window ?? 50, byQuality: worse ? "worst" : "best" });
  }
  if (periods.length >= 2) return ok({ intent: "periods", metrics: metrics.length ? metrics : [...OVERVIEW], players: players.slice(0, 1), periods: [periods[0], periods[1]] });
  if (players.length >= 2) return ok({ intent: "compare", metrics: metrics.length ? metrics : OVERVIEW, players: players.slice(0, 4) });
  if (/\b(trend(?:s|ing)?|over time|rolling|lately|recently|game by game|progress(?:ion)?|changed)\b/.test(full)) return ok({ intent: "trend", metrics: metrics.length ? metrics.slice(0, 1) : ["ops"], players: players.slice(0, 1), window: filter.lastPA ?? 50 });
  if ((quality || /\b(strengths?|weakness(?:es)?|vulnerab|exploit|good at|bad at|attack(?:ed|ing)? him)\b/.test(full)) && !metrics.length && !isWho) {
    const p = players[0] ?? env.selected ?? prev?.players[0];
    if (!p) return { status: "clarify", prompt: "Which hitter?", partial: {}, options: env.players.filter((e) => e.ours).slice(0, 8).map((e) => ask(displayName(e.name), `What are ${displayName(e.name)}'s strengths and weaknesses?`)) };
    return ok({ intent: "strengths", metrics: ["whiff", "chase", "hard_hit"], players: [p], splitBy: splitBy === "pitchType" || /\bpitch/.test(full) ? "pitchType" : undefined });
  }
  if (players.length === 1 && teamWord) return ok({ intent: "vs_team", metrics: metrics.length ? metrics : OVERVIEW, players });
  if (splitBy && !isWho) return ok({ intent: "split", metrics: metrics.length ? metrics.slice(0, 4) : ["swing", "chase", "whiff", "hard_hit"], players: players.slice(0, 1), splitBy, ...(highWord || lowWord || quality ? { sort } : {}) });
  if (isWho || (!players.length && !teamWord && (highWord || lowWord) && metrics.length > 0)) {
    if (!metrics.length) {
      const bad = quality !== undefined && /worst|weakest|struggles?|trouble|toughest/.test(quality);
      const where = describeFilter(filter).map((d) => (["pitchTypes", "pitchGroups"].includes(d.key) ? `against ${d.label}` : /^(vs|with|when|in |last|since)/.test(d.label) ? d.label : `with ${d.label}`)).join(" ");
      return { status: "clarify", prompt: `Rank hitters by which statistic${where ? ` ${where}` : ""}?`, partial: { filter }, options: ["whiff rate", "chase rate", "hard-hit rate", "OPS"].map((x) => ask(`${bad ? "Worst" : "Best"} ${x}`, `Who has the ${bad ? "worst" : "best"} ${x}${where ? ` ${where}` : ""}?`)) };
    }
    return ok({ intent: "leaderboard", metrics: bundle ? metrics.slice(0, 1) : metrics.slice(0, 3), players: [], sort, ...(quality ? { byQuality: /best|better|strongest/.test(quality) ? ("best" as const) : ("worst" as const) } : {}) });
  }
  if (/\b(what happens|how does .*change|change with|different(?:ly)? (?:with|in|when)|affect)\b/.test(full) && has(filter)) return ok({ intent: "context", metrics: metrics.length ? metrics : BUNDLES.approach, players: players.slice(0, 1) });
  if (metrics.length || (players.length && has(filter))) return ok({ intent: "stat", metrics: metrics.length ? metrics : BUNDLES.approach, players: players.slice(0, 1) });
  if (players.length === 1) return ok({ intent: "summary", metrics: OVERVIEW, players });

  return {
    status: "clarify",
    prompt: has(filter) ? "I understood the situation, but not which statistic you want." : "I could not match that to a statistic ABWizard calculates.",
    partial: { filter, players },
    options: has(filter)
      ? ["swing rate", "chase rate", "whiff rate", "hard-hit rate"].map((x) => ask(x, `Team ${x} ${raw}`))
      : [ask("Who has the lowest chase rate?"), ask("What is the team's whiff rate on sliders?"), ask("What does decision differential mean?")],
  };
}

