/** Data Quality page queries: what is missing, unusual or excluded, overall and per file. */
import type { DbAdapter } from "@/lib/ingest";

export interface QualityTotals {
  raw_rows: number; pitches: number; duplicates: number; pas: number; incomplete_pas: number; no_first_pitch: number; gap_pas: number;
  count_conflicts: number; counts_rebuilt: number; no_count: number; no_location: number; no_type: number; other_type: number; no_date: number;
  in_play: number; no_ev: number; bunts_in_play: number; no_result: number; sac_unknown: number; unknown_call: number; no_pitcher_hand: number; no_batter_side: number; no_decision: number;
}
const Q = `
  count(*) AS pitches,
  count(*) FILTER (WHERE is_pa_terminal_pitch) AS pas,
  count(*) FILTER (WHERE is_pa_terminal_pitch AND NOT pa_is_complete) AS incomplete_pas,
  count(*) FILTER (WHERE pa_pitch_seq = 1 AND count_str IS DISTINCT FROM '0-0') AS no_first_pitch,
  count(*) FILTER (WHERE is_pa_terminal_pitch AND pa_has_gap) AS gap_pas,
  count(*) FILTER (WHERE count_conflict) AS count_conflicts,
  count(*) FILTER (WHERE count_reconstructed) AS counts_rebuilt,
  count(*) FILTER (WHERE count_str IS NULL) AS no_count,
  count(*) FILTER (WHERE NOT has_loc) AS no_location,
  count(*) FILTER (WHERE pitch_type IS NULL) AS no_type,
  count(*) FILTER (WHERE pitch_type = 'OT') AS other_type,
  count(*) FILTER (WHERE game_date IS NULL) AS no_date,
  count(*) FILTER (WHERE is_in_play) AS in_play,
  count(*) FILTER (WHERE is_in_play AND NOT is_bunt AND exit_speed IS NULL) AS no_ev,
  count(*) FILTER (WHERE is_in_play AND is_bunt) AS bunts_in_play,
  count(*) FILTER (WHERE is_pa_terminal_pitch AND pa_result = 'InPlayUnknown') AS no_result,
  count(*) FILTER (WHERE is_pa_terminal_pitch AND pa_result = 'Sacrifice') AS sac_unknown,
  count(*) FILTER (WHERE pitch_call = 'Unknown') AS unknown_call,
  count(*) FILTER (WHERE pitcher_throws IS NULL) AS no_pitcher_hand,
  count(*) FILTER (WHERE batter_side IS NULL) AS no_batter_side,
  count(*) FILTER (WHERE NOT is_decision) AS no_decision`;

const nums = (r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "bigint" ? Number(v) : v]));

export async function loadQuality(db: Pick<DbAdapter, "query">): Promise<QualityTotals> {
  const [t] = await db.query(`SELECT ${Q}, (SELECT count(*) FROM pitches_raw) AS raw_rows, (SELECT count(*) - count(DISTINCT pitch_uid) FROM pitches_raw) AS duplicates FROM enriched_pitches`);
  return nums(t as Record<string, unknown>) as unknown as QualityTotals;
}
export type FileQuality = Omit<QualityTotals, "raw_rows" | "duplicates"> & { source_file: string; games: number };
export async function loadFileQuality(db: Pick<DbAdapter, "query">): Promise<FileQuality[]> {
  return (await db.query(`SELECT source_file, count(DISTINCT game_id) AS games, ${Q} FROM enriched_pitches GROUP BY 1 ORDER BY 1`)).map((r) => nums(r as Record<string, unknown>) as unknown as FileQuality);
}

export interface GameOverlap {
  a: string; b: string; game_date: string; a_pitches: number; b_pitches: number; shared: number;
}
/** Same date, different game IDs, and most batter/inning/count/result rows in common: probably one game exported twice. */
export async function loadGameOverlaps(db: Pick<DbAdapter, "query">): Promise<GameOverlap[]> {
  const rows = await db.query(`
    WITH k AS (SELECT DISTINCT game_id, game_date, concat_ws('|', batter_name, inning, pitcher_name, count_str, pa_pitch_seq, pa_num) AS sig
      FROM (SELECT *, DENSE_RANK() OVER (PARTITION BY game_id, batter_name ORDER BY inning, pa_of_inning) AS pa_num FROM enriched_pitches WHERE game_date IS NOT NULL)),
    n AS (SELECT game_id, count(*) AS n FROM k GROUP BY 1)
    SELECT a.game_id AS a, b.game_id AS b, CAST(any_value(a.game_date) AS VARCHAR) AS game_date, any_value(na.n) AS a_pitches, any_value(nb.n) AS b_pitches, count(*) AS shared
    FROM k a JOIN k b ON a.game_date = b.game_date AND a.sig = b.sig AND a.game_id < b.game_id
    JOIN n na ON na.game_id = a.game_id JOIN n nb ON nb.game_id = b.game_id
    GROUP BY 1, 2 HAVING count(*) >= 0.5 * least(any_value(na.n), any_value(nb.n)) ORDER BY 3`);
  return rows.map((r) => nums(r as Record<string, unknown>) as unknown as GameOverlap);
}
