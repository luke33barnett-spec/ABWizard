/** Structured query shared by the text parser and the visual query builder. No SQL, no free text. */
import type { PitchFilter } from "@/lib/stats/filters";
import type { MetricId } from "@/lib/stats/registry";

export type SplitBy = "pitchType" | "pitchFamily" | "count" | "countGroup" | "hand" | "attackZone" | "location" | "velocity" | "season" | "outs";

export type AskIntent =
  | "stat" // one or more metrics for players or the team
  | "leaderboard"
  | "compare" // 2–4 hitters
  | "vs_team"
  | "split" // one subject broken down by a dimension, optionally ranked
  | "context" // the same subject inside vs outside a situation
  | "periods" // two date ranges side by side
  | "improvement" // last N PA vs the N before, ranked across hitters or for one
  | "trend"
  | "sequence"
  | "combo" // high X, low Y
  | "strengths"
  | "search"
  | "summary"
  | "definition";

export interface PeriodRef {
  label: string;
  filter: PitchFilter;
}
export interface AskQuery {
  intent: AskIntent;
  metrics: MetricId[];
  /** Canonical names. Empty = the whole team in scope. */
  players: string[];
  filter: PitchFilter;
  splitBy?: SplitBy;
  sort?: "ascending" | "descending";
  limit?: number;
  /** Overall plate appearances needed to qualify, regardless of pitch filters. */
  minimumOverallPA?: number;
  /** Opportunities needed on the metric itself, after filters. */
  minimumOpportunities?: number;
  window?: number; // PAs for improvement/trend
  periods?: [PeriodRef, PeriodRef];
  combo?: { metric: MetricId; want: "high" | "low" }[];
  searchUnit?: "pa" | "pitch";
  /** Leaderboards in a direction the user named by quality ("best", "worst"). */
  byQuality?: "best" | "worst";
  /** Sequences: length and whether to rank by count or rate. */
  sequenceLength?: 2 | 3;
}

export interface Entity {
  name: string; // canonical "Last, First"
  aliases: string[]; // every source spelling under this identity
  ours: boolean;
  pas: number;
}
export interface AskEnv {
  players: Entity[];
  /** Hitter currently open/selected in the app, for "he", "this hitter". */
  selected: string | null;
  seasons: { id: string; label: string; from: string; to: string }[];
  customPeriods: { name: string; from: string; to: string }[];
  minDate: string | null;
  maxDate: string | null;
}

export type ParseOutcome =
  | { status: "ok"; query: AskQuery; notes: string[]; followUp: boolean }
  | { status: "choose_player"; prompt: string; options: { label: string; question: string }[]; partial: Partial<AskQuery> }
  | { status: "clarify"; prompt: string; options: { label: string; question: string }[]; partial: Partial<AskQuery> }
  | { status: "unsupported"; prompt: string; options: { label: string; question: string }[]; partial: Partial<AskQuery> };
