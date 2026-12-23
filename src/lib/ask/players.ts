/**
 * Finds hitters named in a question. Order: exact full name, approved alias,
 * unique last or first name, then a tightly limited typo match. More than one
 * plausible hitter always comes back as a choice; a typo match is always
 * reported to the user.
 */
import { displayName } from "@/lib/baseball";
import { editDistance, nameKey } from "@/lib/identity";
import type { Entity } from "@/lib/ask/types";

/** Names that are also ordinary words in questions: only read as a name when capitalized mid-sentence or possessive. */
const WORDS = new Set(
  "will chase grant mark case walker ball strike home young swing may march april june august long best high low hand rate zone miss field fields field pitch pitcher hitter team bat batter power short west east brown green white black gray grey rich drew pat bill rob art gene miles cole dale lane park parks stone wood woods hill rice king price cash case fast slow early late love moon day days week month game games last first second third free full even ahead behind show list find compare who what which how many over under above below between since after before against inside outside up down in out away middle heart right left more most less least top".split(" "),
);

export interface PlayerMatch {
  players: string[];
  ambiguous: { text: string; options: string[] }[];
  notes: string[];
  /** Question text with the names blanked, so name words are never read as baseball words. */
  rest: string;
}

interface Tok {
  text: string; // lower case, letters only
  raw: string;
  start: number;
  end: number;
  possessive: boolean;
}

function tokenize(q: string): Tok[] {
  const out: Tok[] = [];
  for (const m of q.matchAll(/[\p{L}][\p{L}'’.\-]*/gu)) {
    const poss = /['’]s$|s['’]$/i.test(m[0]);
    const raw = m[0].replace(/['’]s$/i, "").replace(/['’.]+$/, "");
    out.push({ text: raw.normalize("NFD").replace(/[^a-zA-Z]/g, "").toLowerCase(), raw, start: m.index, end: m.index + m[0].length, possessive: poss });
  }
  return out.filter((t) => t.text);
}

const parts = (name: string): { first: string; last: string } => {
  const [last, first] = nameKey(name.replace(/\s*\([^)]*\)$/, "")).split("|");
  return { first: first.replace(/ /g, ""), last: last.replace(/ (jr|sr|ii|iii|iv)$/, "").replace(/ /g, "") };
};

export function findPlayers(question: string, entities: Entity[]): PlayerMatch {
  const toks = tokenize(question);
  const used = new Set<number>();
  const found: { at: number; name: string }[] = [];
  const ambiguous: { at: number; text: string; options: string[] }[] = [];
  const notes: string[] = [];
  const list = entities.flatMap((e) => [e.name, ...e.aliases].map((n) => ({ e, ...parts(n) })));
  const prefer = (names: Entity[]): string[] => {
    const uniq = [...new Map(names.map((e) => [e.name, e])).values()];
    const ours = uniq.filter((e) => e.ours);
    return (ours.length ? ours : uniq).sort((a, b) => b.pas - a.pas).map((e) => e.name);
  };
  const take = (i: number, len: number, options: string[], note?: string) => {
    for (let k = 0; k < len; k++) used.add(i + k);
    const text = toks.slice(i, i + len).map((t) => t.raw).join(" ");
    if (options.length === 1) {
      found.push({ at: i, name: options[0] });
      if (note) notes.push(note);
    } else ambiguous.push({ at: i, text, options: options.slice(0, 6) });
  };
  const nameLike = (t: Tok, i: number) => !WORDS.has(t.text) || (/^\p{Lu}/u.test(t.raw) && (i > 0 || t.possessive));

  // 1–2. Full names, either order, over canonical names and approved aliases.
  for (let len = 4; len >= 2; len--)
    for (let i = 0; i + len <= toks.length; i++) {
      if ([...Array(len).keys()].some((k) => used.has(i + k))) continue;
      const joined = toks.slice(i, i + len).map((t) => t.text).join("");
      const hit = list.filter((x) => x.first && (x.first + x.last === joined || x.last + x.first === joined));
      if (hit.length) take(i, len, prefer(hit.map((h) => h.e)));
    }
  // 3. A single last or first name.
  toks.forEach((t, i) => {
    if (used.has(i) || t.text.length < 2 || !nameLike(t, i)) return;
    const last = list.filter((x) => x.last === t.text);
    const first = last.length ? [] : list.filter((x) => x.first === t.text);
    const hit = last.length ? last : first;
    if (hit.length) take(i, 1, prefer(hit.map((h) => h.e)));
  });
  // 4. Typos: never for words that mean something in baseball, never for short words.
  const close = (a: string, b: string) => b.length >= 4 && editDistance(a, b) <= (b.length >= 8 ? 2 : 1);
  for (let i = 0; i < toks.length; i++) {
    if (used.has(i) || VOCAB.has(toks[i].text)) continue;
    const a = toks[i];
    const b = toks[i + 1];
    if (b && !used.has(i + 1)) {
      const hit = list.filter((x) => x.first && ((close(a.text, x.first) || a.text === x.first) && (close(b.text, x.last) || b.text === x.last)));
      if (hit.length) {
        const o = prefer(hit.map((h) => h.e));
        take(i, 2, o, `Read “${a.raw} ${b.raw}” as ${displayName(o[0])}.`);
        continue;
      }
    }
    if (a.text.length < 5 || !/^\p{Lu}/u.test(a.raw)) continue;
    const hit = list.filter((x) => close(a.text, x.last) || (x.first.length >= 5 && close(a.text, x.first)));
    if (hit.length) {
      const o = prefer(hit.map((h) => h.e));
      take(i, 1, o, `Read “${a.raw}” as ${displayName(o[0])}.`);
    }
  }
  let rest = question;
  for (const i of used) rest = rest.slice(0, toks[i].start) + " ".repeat(toks[i].end - toks[i].start) + rest.slice(toks[i].end);
  found.sort((x, y) => x.at - y.at);
  return { players: [...new Set(found.map((f) => f.name))], ambiguous, notes, rest };
}

/** Capitalized words that are not a known name, a sentence start or baseball vocabulary: probably a name we do not have. */
export function unknownNames(rest: string): string[] {
  return tokenize(rest)
    .filter((t, i) => /^\p{Lu}\p{Ll}/u.test(t.raw) && (i > 0 || t.possessive) && !VOCAB.has(t.text) && !WORDS.has(t.text))
    .map((t) => t.raw);
}

const VOCAB = new Set(
  "alabama bama tide crimson abwizard january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec fall spring summer winter rate rates percentage percent average chase chases chased chasing whiff whiffs whiffed whiffing freeze freezes froze frozen freezing swing swings swinging swung take takes taken taking miss misses missed missing contact contacts strike strikes strikeout strikeouts walk walks walked fastball fastballs heater heaters slider sliders sweeper sweepers curve curves curveball curveballs changeup changeups change splitter splitters sinker sinkers cutter cutters breaking offspeed righty righties lefty lefties right left handed pitching pitcher pitchers pitch pitches count counts plate appearance appearances hitter hitters batter batters player players zone heart shadow waste inside outside high higher highest low lower lowest most least more less best worst better worse strong strongest weak weakest team teammates hard hit hits exit velocity velo speed launch angle power slugging base percent percentage between compare compared comparison versus against show every each which what when where whose does doing have has had been being would could should there their these those with without while after before during since until over under above below behind ahead even full first second third three four five ten games game season seasons period periods report reports scouting generate selected this that from into than then them they produce produces sequence sequences difference differ differs approach discipline improve improved improving improvement trend trends rolling recent recently lately aggressive passive patient happens happen frequently often list find give tell about summary summarize strengths weaknesses explain define definition calculate calculated mean means minimum maximum least runners scoring position outs bases loaded home runs singles doubles triples swings fouls foul balls called looking doing expand expands fish fishing punchouts punchout passes free elevated around only just also same".split(" "),
);

const FILLER = new Set(
  "a an the of on in at to by for with and or but not no is are was were be am i me my you your we us our it its his her him he she they them their this that these those what whats which who whos whose when where why how do does did done doing have has had having can could should would will shall may might must if so as than then too very much many more most less least any all each every some one ones only just also please hey hi hello thanks tell show list find give get gets got see sees seen saw look looking looks want need know like likes make makes made go goes going come comes put puts per vs versus against from into over under out off up down about around between among during through while after before since until again still ever never always often frequently usually typically currently now today overall total totals number numbers amount kind type types sort times time instead same other others there here theres thing things stuff guys guy kid kids hitter hitters batter batters player players team teams pitch pitches pitcher pitchers pitching plate appearance appearances rate rates percent percentage pct stat stats statistic statistics situation situations particular specific terms term happens happen face faced facing faces against bat bats batting swing swings let lets s t d m re ve ll leader leaders leaderboard ended ending ends end different way ways thrown throws throw pitched given ranked ranking rankings getting row".split(" "),
);
/** Words left after every rule has run that carry meaning we did not understand. */
export function unusedWords(rest: string): string[] {
  return [...rest.matchAll(/[a-z][a-z'\-]*/g)].map((m) => m[0].replace(/'s$|'$/, "")).filter((w) => w.length >= 3 && !FILLER.has(w) && !VOCAB.has(w.replace(/[^a-z]/g, "")));
}
