/** Everything the user creates in the app apart from the pitch data itself. Stored as one JSON value. */
import { EMPTY_IDENTITY, type IdentityState } from "@/lib/identity";
import { parseSavedFilters, type CustomPeriod, type GlobalFilters } from "@/lib/periods";

export interface Annotation {
  id: string;
  hitter: string;
  date: string;
  text: string;
}
export interface SavedReport {
  id: string;
  hitter: string;
  createdAt: string;
  filters: GlobalFilters;
  notes: string;
  detailed: boolean;
}
export interface SavedQuestion {
  text: string;
  at: string;
}
export interface UserData {
  version: 1;
  identity: IdentityState;
  periods: CustomPeriod[];
  /** game_id → category name chosen by the user. */
  gameTags: Record<string, string>;
  annotations: Annotation[];
  reports: SavedReport[];
  favorites: string[];
  recents: string[];
  savedQuestions: SavedQuestion[];
  recentQuestions: string[];
  rosterColumns: string[] | null;
  presentation: { hitters: string[]; hidden: string[] };
  reportFooter: boolean;
}

export const EMPTY_USER_DATA: UserData = {
  version: 1, identity: EMPTY_IDENTITY, periods: [], gameTags: {}, annotations: [], reports: [], favorites: [], recents: [], savedQuestions: [], recentQuestions: [],
  rosterColumns: null, presentation: { hitters: [], hidden: [] }, reportFooter: true,
};
export const USER_DATA_KEY = "user-data-v1";

const str = (v: unknown): v is string => typeof v === "string";
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter(str) : []);
const objs = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object") : []);

/** Reads stored or imported user data defensively: anything malformed is dropped, never trusted. */
export function parseUserData(raw: unknown): UserData {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const id = (o.identity ?? {}) as Record<string, unknown>;
  const pres = (o.presentation ?? {}) as Record<string, unknown>;
  const day = /^\d{4}-\d{2}-\d{2}$/;
  return {
    version: 1,
    identity: {
      merges: objs(id.merges)
        .filter((m) => str(m.id) && str(m.canonicalName) && objs(m.members).every((x) => str(x.name) && str(x.team)) && objs(m.members).length >= 2)
        .map((m) => ({ id: m.id as string, canonicalName: m.canonicalName as string, members: objs(m.members).map((x) => ({ name: x.name as string, team: x.team as string })), createdAt: String(m.createdAt ?? ""), ...(str(m.reversedAt) ? { reversedAt: m.reversedAt } : {}) })),
      notDuplicates: strs(id.notDuplicates),
    },
    periods: objs(o.periods).filter((p) => str(p.id) && str(p.name) && str(p.from) && day.test(p.from) && str(p.to) && day.test(p.to)) as unknown as CustomPeriod[],
    gameTags: Object.fromEntries(Object.entries((o.gameTags ?? {}) as object).filter(([, v]) => str(v) && v)),
    annotations: objs(o.annotations).filter((a) => str(a.id) && str(a.hitter) && str(a.date) && day.test(a.date) && str(a.text)) as unknown as Annotation[],
    reports: objs(o.reports).filter((r) => str(r.id) && str(r.hitter)).map((r) => ({ id: r.id as string, hitter: r.hitter as string, createdAt: String(r.createdAt ?? ""), filters: parseSavedFilters(r.filters), notes: str(r.notes) ? r.notes : "", detailed: r.detailed === true })),
    favorites: strs(o.favorites),
    recents: strs(o.recents).slice(0, 12),
    savedQuestions: objs(o.savedQuestions).filter((q) => str(q.text)).map((q) => ({ text: q.text as string, at: String(q.at ?? "") })),
    recentQuestions: strs(o.recentQuestions).slice(0, 20),
    rosterColumns: Array.isArray(o.rosterColumns) ? strs(o.rosterColumns) : null,
    presentation: { hitters: strs(pres.hitters), hidden: strs(pres.hidden) },
    reportFooter: o.reportFooter !== false,
  };
}
