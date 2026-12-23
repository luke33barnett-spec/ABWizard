/**
 * Date periods and game categories. Season names are derived from the dates in
 * the data (Aug–Dec = Fall, Jan–Jul = Spring), so new seasons appear on their
 * own. Nothing here claims a game was official: categories exist only when the
 * user assigns them.
 */
import type { PitchFilter } from "@/lib/stats/filters";
import { OUR_TEAM_CODE } from "@/lib/baseball";

export interface CustomPeriod {
  id: string;
  name: string;
  from: string;
  to: string;
}

export type PeriodChoice =
  | { kind: "all" }
  | { kind: "season"; id: string } // "2025-fall"
  | { kind: "lastGames"; n: number }
  | { kind: "lastPA"; n: number }
  | { kind: "custom"; id: string }
  | { kind: "range"; from: string | null; to: string | null };

export interface Season {
  id: string;
  label: string;
  from: string;
  to: string;
  games: number;
}

export function seasonOf(date: string): Omit<Season, "games"> {
  const y = Number(date.slice(0, 4));
  const fall = Number(date.slice(5, 7)) >= 8;
  return fall
    ? { id: `${y}-fall`, label: `Fall ${y}`, from: `${y}-08-01`, to: `${y}-12-31` }
    : { id: `${y}-spring`, label: `Spring ${y}`, from: `${y}-01-01`, to: `${y}-07-31` };
}

/** One entry per season that actually has games, oldest first. */
export function seasonsFrom(games: { game_date: string | null }[]): Season[] {
  const m = new Map<string, Season>();
  for (const g of games) {
    if (!g.game_date) continue;
    const s = seasonOf(g.game_date);
    const cur = m.get(s.id) ?? { ...s, games: 0 };
    cur.games++;
    m.set(s.id, cur);
  }
  return [...m.values()].sort((a, b) => a.from.localeCompare(b.from));
}

export function periodFilter(p: PeriodChoice, seasons: Season[], custom: CustomPeriod[]): PitchFilter {
  switch (p.kind) {
    case "all":
      return {};
    case "season": {
      const s = seasons.find((x) => x.id === p.id);
      return s ? { dateFrom: s.from, dateTo: s.to } : {};
    }
    case "custom": {
      const c = custom.find((x) => x.id === p.id);
      return c ? { dateFrom: c.from, dateTo: c.to } : {};
    }
    case "lastGames":
      return { lastGames: p.n };
    case "lastPA":
      return { lastPA: p.n };
    case "range":
      return { dateFrom: p.from ?? undefined, dateTo: p.to ?? undefined };
  }
}

export function periodLabel(p: PeriodChoice, seasons: Season[], custom: CustomPeriod[]): string {
  switch (p.kind) {
    case "all":
      return seasons.length > 1 ? `All data (${seasons.map((s) => s.label).join(" + ")})` : "All data";
    case "season":
      return seasons.find((s) => s.id === p.id)?.label ?? "Season not in this dataset";
    case "custom":
      return custom.find((c) => c.id === p.id)?.name ?? "Deleted period";
    case "lastGames":
      return `Each hitter's last ${p.n} games`;
    case "lastPA":
      return `Each hitter's last ${p.n} PA`;
    case "range":
      return p.from || p.to ? `${p.from ?? "start"} to ${p.to ?? "today"}` : "All data";
  }
}

/** The comparable stretch immediately before a period, or null when there isn't one. */
export function previousPeriod(p: PeriodChoice, seasons: Season[]): { filter: PitchFilter; label: string } | null {
  if (p.kind === "lastPA") return { filter: { paRange: [p.n + 1, p.n * 2] }, label: `previous ${p.n} PA` };
  if (p.kind === "lastGames") return { filter: { gameRange: [p.n + 1, p.n * 2] }, label: `previous ${p.n} games` };
  if (p.kind === "season") {
    const i = seasons.findIndex((s) => s.id === p.id);
    const prev = seasons[i - 1];
    return prev ? { filter: { dateFrom: prev.from, dateTo: prev.to }, label: prev.label } : null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Global filter bar state
// ---------------------------------------------------------------------------
export interface GlobalFilters {
  team: string; // team code or "ALL"
  pitcherHand: "ALL" | "R" | "L";
  period: PeriodChoice;
  pitch: string; // "ALL" | "G:Fastball" | "T:SL"
  /** Game categories to include; empty = all games. "" stands for uncategorized. */
  categories: string[];
  /** Minimum plate appearances for leaderboards, percentiles and the approach map. */
  minPA: number;
  /** Minimum opportunities before a split is treated as readable. */
  minN: number;
}

export const DEFAULT_FILTERS: GlobalFilters = { team: OUR_TEAM_CODE, pitcherHand: "ALL", period: { kind: "all" }, pitch: "ALL", categories: [], minPA: 50, minN: 10 };

export interface FilterContext {
  seasons: Season[];
  customPeriods: CustomPeriod[];
  gameTags: Record<string, string>;
  gameIds: string[];
}

export function globalToFilter(g: GlobalFilters, ctx: FilterContext): PitchFilter {
  const f: PitchFilter = { ...periodFilter(g.period, ctx.seasons, ctx.customPeriods) };
  if (g.team !== "ALL") f.team = g.team;
  if (g.pitcherHand !== "ALL") f.pitcherHand = g.pitcherHand;
  if (g.pitch.startsWith("G:")) f.pitchGroups = [g.pitch.slice(2) as never];
  else if (g.pitch.startsWith("T:")) f.pitchTypes = [g.pitch.slice(2) as never];
  if (g.categories.length) f.gameIds = ctx.gameIds.filter((id) => g.categories.includes(ctx.gameTags[id] ?? ""));
  return f;
}

/** Reads saved filters of any earlier version; unknown or damaged values fall back to defaults. */
export function parseSavedFilters(raw: unknown): GlobalFilters {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const f = { ...DEFAULT_FILTERS };
  if (typeof o.team === "string") f.team = o.team;
  if (o.pitcherHand === "R" || o.pitcherHand === "L") f.pitcherHand = o.pitcherHand;
  if (typeof o.pitch === "string" && /^(ALL|G:(Fastball|Breaking|Offspeed)|T:(FF|SI|FC|SL|ST|CU|CH|FS|KN|OT))$/.test(o.pitch)) f.pitch = o.pitch;
  if (Array.isArray(o.categories)) f.categories = o.categories.filter((c): c is string => typeof c === "string");
  if (typeof o.minPA === "number" && o.minPA >= 0) f.minPA = o.minPA;
  if (typeof o.minN === "number" && o.minN >= 0) f.minN = o.minN;
  const p = o.period as PeriodChoice | undefined;
  if (p && typeof p === "object" && ["all", "season", "lastGames", "lastPA", "custom", "range"].includes(p.kind)) f.period = p;
  // v1 stored a plain date range.
  else if (typeof o.dateFrom === "string" || typeof o.dateTo === "string")
    f.period = { kind: "range", from: (o.dateFrom as string) ?? null, to: (o.dateTo as string) ?? null };
  return f;
}
