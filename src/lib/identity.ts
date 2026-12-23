/**
 * Player identity. Source spellings are never altered: `player_map` points each
 * (source name, team) at a canonical player, and rebuilding `enriched_pitches`
 * applies it. Undoing a merge just removes the pointer.
 *
 * Only spellings that are identical after case/space/punctuation clean-up are
 * joined automatically. Everything else (typos, nicknames) is a suggestion a
 * person has to approve.
 */
import type { DbAdapter } from "@/lib/ingest";
import { CREATE_PLAYER_MAP_SQL } from "@/lib/sql/schema";
import { OUR_TEAM_CODE } from "@/lib/baseball";

export interface PlayerRef {
  name: string; // as stored in pitches_raw.batter_name
  team: string; // "" when unknown
}
export interface MergeRecord {
  id: string;
  canonicalName: string;
  members: PlayerRef[];
  createdAt: string;
  /** Set when undone. The record stays as history. */
  reversedAt?: string;
}
export interface IdentityState {
  merges: MergeRecord[];
  /** Pair keys a person has marked as different people. */
  notDuplicates: string[];
}
export const EMPTY_IDENTITY: IdentityState = { merges: [], notDuplicates: [] };

export interface PlayerSource extends PlayerRef {
  pitches: number;
  pas: number;
  games: number;
  sides: string[];
  ids: string[];
  first: string | null;
  last: string | null;
}

/** "PLATT,  jo-hn Jr." → "platt jr|john" style key: case, accents, punctuation and spacing ignored. */
export function nameKey(name: string): string {
  const flat = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const [last, ...rest] = flat.split(",");
  const tidy = (s: string) => s.replace(/['’.\-]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  return `${tidy(last)}|${tidy(rest.join(" "))}`;
}
export const refKey = (r: PlayerRef): string => `${nameKey(r.name)}@${r.team}`;
export const pairKey = (a: PlayerRef, b: PlayerRef): string => [refKey(a), refKey(b)].sort().join("~");

export interface MappedPlayer {
  source: PlayerRef;
  playerId: string;
  canonicalName: string;
}

export function computePlayerMap(sources: PlayerSource[], state: IdentityState): MappedPlayer[] {
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    let r = k;
    while (parent.get(r) !== undefined && parent.get(r) !== r) r = parent.get(r)!;
    return r;
  };
  for (const s of sources) if (!parent.has(refKey(s))) parent.set(refKey(s), refKey(s));
  const chosen = new Map<string, string>(); // root → approved canonical name
  for (const m of state.merges) {
    if (m.reversedAt) continue;
    const keys = m.members.map(refKey);
    keys.forEach((k) => parent.has(k) || parent.set(k, k));
    const root = find(keys[0]);
    const kept = [root, ...keys.map(find)].map((k) => chosen.get(k)).find(Boolean);
    for (const k of keys) parent.set(find(k), root);
    chosen.set(root, m.canonicalName || kept || "");
  }
  const groups = new Map<string, PlayerSource[]>();
  for (const s of sources) {
    const r = find(refKey(s));
    groups.set(r, [...(groups.get(r) ?? []), s]);
  }
  const built = [...groups.entries()].map(([root, members]) => {
    const top = [...members].sort((a, b) => b.pitches - a.pitches || a.name.localeCompare(b.name))[0];
    const approved = chosen.get(root);
    return { root, members, name: approved || top.name, ours: members.some((m) => m.team === OUR_TEAM_CODE), team: top.team };
  });
  // The same name on two teams is two people until someone merges them; ours keeps the plain name.
  const byName = new Map<string, typeof built>();
  for (const g of built) byName.set(nameKey(g.name), [...(byName.get(nameKey(g.name)) ?? []), g]);
  for (const same of byName.values()) {
    if (same.length < 2) continue;
    const plain = same.find((g) => g.ours) ?? null;
    for (const g of same) if (g !== plain) g.name = `${g.name} (${g.team || "no team"})`;
  }
  return built.flatMap((g) => g.members.map((m) => ({ source: { name: m.name, team: m.team }, playerId: `p:${g.root}`, canonicalName: g.name })));
}

export async function loadPlayerSources(db: DbAdapter): Promise<PlayerSource[]> {
  const rows = await db.query<Record<string, unknown>>(`
    SELECT batter_name AS name, coalesce(batter_team, '') AS team,
      count(DISTINCT pitch_uid) AS pitches, count(DISTINCT game_id) AS games,
      count(DISTINCT concat_ws('_', game_id, inning, top_bottom, pa_of_inning)) AS pas,
      string_agg(DISTINCT batter_side, ',') AS sides, string_agg(DISTINCT batter_id, ',') AS ids,
      CAST(min(game_date) AS VARCHAR) AS first, CAST(max(game_date) AS VARCHAR) AS last
    FROM pitches_raw GROUP BY 1, 2`);
  const split = (v: unknown) => (v ? String(v).split(",").sort() : []);
  return rows.map((r) => ({
    name: String(r.name), team: String(r.team), pitches: Number(r.pitches), pas: Number(r.pas), games: Number(r.games),
    sides: split(r.sides), ids: split(r.ids), first: (r.first as string) ?? null, last: (r.last as string) ?? null,
  }));
}

/** Writes player_map. Values are bound, never concatenated. */
export async function applyIdentity(db: DbAdapter, state: IdentityState): Promise<PlayerSource[]> {
  const sources = await loadPlayerSources(db);
  await db.exec("DROP TABLE IF EXISTS player_map");
  await db.exec(CREATE_PLAYER_MAP_SQL);
  const map = computePlayerMap(sources, state);
  for (let i = 0; i < map.length; i += 100) {
    const part = map.slice(i, i + 100);
    await db.query(
      `INSERT INTO player_map VALUES ${part.map(() => "(?, ?, ?, ?)").join(", ")}`,
      part.flatMap((m) => [m.source.name, m.source.team, m.playerId, m.canonicalName]),
    );
  }
  return sources;
}

// ---------------------------------------------------------------------------
// Suggestions
// ---------------------------------------------------------------------------
const NICKNAMES: string[][] = [
  ["joseph", "joe", "joey"], ["william", "will", "bill", "billy", "willy", "liam"], ["robert", "rob", "bob", "bobby", "robbie"], ["zachary", "zackary", "zackery", "zach", "zack", "zac", "zak"],
  ["michael", "mike", "mikey"], ["matthew", "matt"], ["christopher", "chris", "topher"], ["nicholas", "nick", "nicolas", "nico"], ["alexander", "alex", "xander", "zander"],
  ["benjamin", "ben", "benny"], ["samuel", "sam", "sammy"], ["daniel", "dan", "danny"], ["david", "dave", "davey"], ["thomas", "tom", "tommy"], ["james", "jim", "jimmy", "jamie"],
  ["john", "johnny", "jack", "jon"], ["jonathan", "jon", "jonny", "john"], ["andrew", "andy", "drew"], ["anthony", "tony"], ["edward", "ed", "eddie", "ted"], ["richard", "rick", "ricky", "rich", "dick"],
  ["charles", "charlie", "chuck", "chase"], ["jacob", "jake"], ["joshua", "josh"], ["timothy", "tim"], ["steven", "stephen", "steve"], ["gregory", "greg"], ["jeffrey", "jeff"], ["kenneth", "ken", "kenny"],
  ["ronald", "ron", "ronnie"], ["donald", "don", "donnie"], ["patrick", "pat"], ["peter", "pete"], ["nathaniel", "nathan", "nate"], ["cameron", "cam"], ["maxwell", "max"], ["theodore", "theo", "ted", "teddy"],
  ["gabriel", "gabe"], ["raymond", "ray"], ["lawrence", "larry"], ["vincent", "vince", "vinny"], ["frederick", "fred", "freddie"], ["bradley", "brad"], ["jeremiah", "jeremy", "jerry"], ["augustus", "gus", "august"],
  ["leonard", "leo", "len"], ["russell", "russ"], ["harrison", "harry"], ["henry", "hank"], ["isaac", "ike"], ["dominic", "dom", "dominick"], ["tyler", "ty"], ["walter", "walt"], ["phillip", "philip", "phil"],
];

export function isNickname(a: string, b: string): boolean {
  return a !== b && NICKNAMES.some((g) => g.includes(a) && g.includes(b));
}

/** Damerau–Levenshtein (adjacent swaps count once). */
export function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

export interface DuplicateSuggestion {
  key: string;
  a: PlayerSource;
  b: PlayerSource;
  confidence: "Strong" | "Possible" | "Weak";
  reasons: string[];
  cautions: string[];
}

type Closeness = "same" | "nickname" | "short" | "typo" | null;
function closeness(a: string, b: string, first: boolean): Closeness {
  if (!a || !b) return null;
  if (a === b) return "same";
  if (first && isNickname(a, b)) return "nickname";
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  if (first && l.startsWith(s) && (s.length >= 3 || s.length === 1)) return "short";
  const max = Math.max(a.length, b.length) >= 8 ? 2 : Math.max(a.length, b.length) >= 4 ? 1 : 0;
  return editDistance(a, b) <= max ? "typo" : null;
}

/** `together` = plate appearances where both spellings occur in the SAME PA; `sameGame` = games where both batted. */
export function suggestDuplicates(sources: PlayerSource[], state: IdentityState, overlap: Map<string, { sameGame: number; samePa: number }> = new Map()): DuplicateSuggestion[] {
  const map = new Map(computePlayerMap(sources, state).map((m) => [refKey(m.source), m.playerId]));
  const dismissed = new Set(state.notDuplicates);
  // One entry per canonical spelling key (identical-after-cleanup spellings are already joined).
  const uniq = new Map<string, PlayerSource>();
  for (const s of sources) {
    const k = refKey(s);
    const c = uniq.get(k);
    if (!c || s.pitches > c.pitches) uniq.set(k, s);
  }
  const list = [...uniq.values()];
  const out: DuplicateSuggestion[] = [];
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      if (a.team !== b.team && a.team && b.team) continue; // different teams are never suggested
      if (map.get(refKey(a)) === map.get(refKey(b))) continue;
      const key = pairKey(a, b);
      if (dismissed.has(key)) continue;
      const [la, fa] = nameKey(a.name).split("|");
      const [lb, fb] = nameKey(b.name).split("|");
      const last = closeness(la, lb, false);
      const first = closeness(fa, fb, true);
      const sameId = a.ids.some((x) => b.ids.includes(x));
      const nameMatch = last !== null && first !== null && (last === "same" || first === "same");
      if (!nameMatch && !sameId) continue;
      const reasons: string[] = [];
      const cautions: string[] = [];
      if (sameId) reasons.push("Same player ID in the source files");
      if (last === "same") reasons.push("Same last name");
      if (last === "typo") reasons.push("Last names differ by a letter or two");
      if (first === "same") reasons.push("Same first name");
      if (first === "nickname") reasons.push("First names are a known nickname pair");
      if (first === "short") reasons.push("One first name is a short form of the other");
      if (first === "typo") reasons.push("First names differ by a letter or two");
      if (!nameMatch) cautions.push("The names themselves are not similar");
      const o = overlap.get(key);
      if (o?.samePa) reasons.push(`Both spellings appear inside ${o.samePa} of the same plate appearance${o.samePa === 1 ? "" : "s"}`);
      else if (o?.sameGame) cautions.push(`Both batted in ${o.sameGame} of the same game${o.sameGame === 1 ? "" : "s"}, in separate plate appearances, so they may be two people`);
      const sidesClash = a.sides.length > 0 && b.sides.length > 0 && !a.sides.some((x) => b.sides.includes(x));
      if (sidesClash) cautions.push("They bat from different sides (possible for a switch hitter)");
      else if (a.sides.length && b.sides.length) reasons.push("Batting side is compatible");
      if (!sameId && a.ids.length && b.ids.length) cautions.push("Player IDs differ in the source files");
      const strong = sameId || Boolean(o?.samePa) || (last === "same" && (first === "nickname" || first === "short")) || (first === "same" && last === "typo");
      const blocked = sidesClash || (!o?.samePa && (o?.sameGame ?? 0) > 0);
      out.push({ key, a: a.pitches >= b.pitches ? a : b, b: a.pitches >= b.pitches ? b : a, confidence: blocked ? "Weak" : strong ? "Strong" : "Possible", reasons, cautions });
    }
  const rank = { Strong: 0, Possible: 1, Weak: 2 };
  return out.sort((x, y) => rank[x.confidence] - rank[y.confidence] || Math.min(y.a.pitches, y.b.pitches) - Math.min(x.a.pitches, x.b.pitches));
}

/** Overlap evidence for pairs on one team, computed in SQL on source spellings. */
export async function loadOverlap(db: DbAdapter, sources: PlayerSource[]): Promise<Map<string, { sameGame: number; samePa: number }>> {
  const cand = suggestDuplicates(sources, EMPTY_IDENTITY);
  const out = new Map<string, { sameGame: number; samePa: number }>();
  for (const c of cand.slice(0, 200)) {
    const [r] = await db.query<Record<string, unknown>>(
      `WITH a AS (SELECT DISTINCT game_id, inning, top_bottom, pa_of_inning FROM pitches_raw WHERE batter_name = ? AND coalesce(batter_team, '') = ?),
            b AS (SELECT DISTINCT game_id, inning, top_bottom, pa_of_inning FROM pitches_raw WHERE batter_name = ? AND coalesce(batter_team, '') = ?)
       SELECT (SELECT count(DISTINCT a.game_id) FROM a JOIN b USING (game_id)) AS g,
              (SELECT count(*) FROM a JOIN b USING (game_id, inning, top_bottom, pa_of_inning)) AS p`,
      [c.a.name, c.a.team, c.b.name, c.b.team],
    );
    out.set(c.key, { sameGame: Number(r.g), samePa: Number(r.p) });
  }
  return out;
}

export function addMerge(state: IdentityState, canonicalName: string, members: PlayerRef[], now = new Date()): IdentityState {
  if (members.length < 2) throw new Error("A merge needs at least two spellings.");
  const rec: MergeRecord = { id: `m${now.getTime().toString(36)}${state.merges.length}`, canonicalName, members: members.map(({ name, team }) => ({ name, team })), createdAt: now.toISOString() };
  return { ...state, merges: [...state.merges, rec] };
}
export function reverseMerge(state: IdentityState, id: string, now = new Date()): IdentityState {
  return { ...state, merges: state.merges.map((m) => (m.id === id && !m.reversedAt ? { ...m, reversedAt: now.toISOString() } : m)) };
}
export function markDifferent(state: IdentityState, key: string): IdentityState {
  return state.notDuplicates.includes(key) ? state : { ...state, notDuplicates: [...state.notDuplicates, key] };
}
