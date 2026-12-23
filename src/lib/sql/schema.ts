/**
 * Every derived column in ABWizard is defined here, once:
 *
 *   pitches_raw       one row per imported pitch per file (what is persisted)
 *   player_map        (source name, team) → canonical player, from src/lib/identity.ts
 *   enriched_pitches  deduped, identity-resolved, flagged, sequenced. Query this one.
 *
 * Metric numerators/denominators are NOT here; they live in
 * src/lib/stats/registry.ts and are written in terms of these columns.
 * docs/METHODOLOGY.md explains the choices in plain English.
 */
import { RAW_COLUMNS } from "@/lib/schema-mapper";

/** Rulebook width (17 in plate + one ball radius each side) and a fixed 1.5–3.5 ft height, in feet. */
export const ZONE = { halfWidth: 0.83, bottom: 1.5, top: 3.5 } as const;
const ZMID = (ZONE.top + ZONE.bottom) / 2;
const ZHALF = (ZONE.top - ZONE.bottom) / 2;
const THIRD_X = ZONE.halfWidth / 3;
const THIRD_LO = ZONE.bottom + (ZONE.top - ZONE.bottom) / 3;
const THIRD_HI = ZONE.top - (ZONE.top - ZONE.bottom) / 3;

const RAW_NAMES = RAW_COLUMNS.map(([n]) => n as string);
const RAW_TYPE = new Map<string, string>([...RAW_COLUMNS.map(([n, t]) => [n as string, t] as [string, string]), ["ingest_seq", "INTEGER"]]);

export function createRawTableSql(): string {
  const cols = RAW_COLUMNS.map(([name, type]) => `  ${name} ${type}`).join(",\n");
  return `CREATE TABLE IF NOT EXISTS pitches_raw (\n${cols},\n  ingest_seq INTEGER\n);`;
}

const CSV_OPTS = `header = true, auto_detect = false, delim = ',', quote = '"', escape = '"', nullstr = '\\N'`;

/** read_csv() over a staging CSV written by toStagingCsv(). Core DuckDB only, no extension downloads. */
export function readRawCsvSql(path: string, columns: string[] = RAW_NAMES): string {
  // Columns this version does not know (a snapshot from a newer app) are read as text and ignored by name.
  const spec = columns.map((n) => `'${n.replace(/'/g, "''")}': '${RAW_TYPE.get(n) ?? "VARCHAR"}'`).join(", ");
  return `read_csv('${path}', ${CSV_OPTS}, columns = {${spec}})`;
}

/**
 * Loads a snapshot by COLUMN NAME so a file saved by any earlier version (fewer
 * columns) or later version (more columns) restores without loss or failure.
 */
export function restoreRawSql(path: string, headerLine: string): string {
  const cols = headerLine.replace(/^\uFEFF/, "").trim().split(",").map((c) => c.replace(/^"|"$/g, ""));
  const known = cols.filter((c) => RAW_TYPE.has(c));
  if (!known.includes("pitch_uid") || !known.includes("batter_name")) throw new Error("This file is not an ABWizard dataset snapshot.");
  return `INSERT INTO pitches_raw (${known.join(", ")}) SELECT ${known.join(", ")} FROM ${readRawCsvSql(path, cols)}`;
}

export const COPY_RAW_OPTS = `(FORMAT CSV, HEADER true, NULLSTR '\\N', QUOTE '"', ESCAPE '"')`;

export const CREATE_PLAYER_MAP_SQL = `CREATE TABLE IF NOT EXISTS player_map (
  source_name VARCHAR, source_team VARCHAR, player_id VARCHAR, canonical_name VARCHAR)`;

const SWINGS = "('StrikeSwinging','FoulBall','InPlay')";
const CALL_KEY = "regexp_replace(lower(coalesce(pitch_call_raw, '')), '[^a-z]', '', 'g')";

/** Order of pitches inside a plate appearance. */
const PA_ORDER = "pitch_of_pa NULLS LAST, pitch_no NULLS LAST, row_idx, pitch_uid";

/**
 * One statement, staged CTEs:
 *  dedup   newest import wins per pitch_uid
 *  named   canonical identity + PA key (computed AFTER identity, so a name typo mid-PA cannot split it)
 *  ord     pitch order and "breaks": a missing pitch number or a new pitcher starts a new segment
 *  cnt     count reconstruction from the calls, used only where the export has no valid count
 *  flag    location bands and per-pitch flags
 *  pa      one row per PA: result, at-bat eligibility
 *  final   lag/lead columns, computed inside a segment only (never across PAs, pitchers or gaps)
 */
export const BUILD_ENRICHED_SQL = `
CREATE OR REPLACE TABLE enriched_pitches AS
WITH dedup AS (
  SELECT * FROM pitches_raw
  QUALIFY ROW_NUMBER() OVER (PARTITION BY pitch_uid ORDER BY ingest_seq DESC, row_idx) = 1
),
named AS (
  SELECT d.* EXCLUDE (batter_name, pitch_call, hit_type, event_result, exit_speed),
    coalesce(m.canonical_name, d.batter_name) AS batter_name,
    coalesce(m.player_id, d.batter_name) AS player_id,
    d.batter_name AS batter_source_name,
    CASE WHEN ${CALL_KEY} LIKE 'foultip%' THEN 'StrikeSwinging' ELSE d.pitch_call END AS pitch_call,
    nullif(d.hit_type, '') AS hit_type,
    coalesce(d.hit_type, '') ILIKE '%bunt%' OR coalesce(d.pitch_call_raw, '') ILIKE '%bunt%' OR coalesce(d.event_result, '') = 'SacBunt' AS is_bunt,
    ${CALL_KEY} IN ('ballintentional','intentionalball') AS is_intentional_ball,
    -- Not a pitch the hitter could offer at (intentional balls, clock violations, pitchouts) or an unknown call.
    ${CALL_KEY} IN ('ballintentional','intentionalball','automaticball','ballautomatic','automaticstrike','strikeautomatic','pitchout')
      OR d.pitch_call = 'Unknown' AS no_decision_,
    CASE WHEN d.event_result = 'Sacrifice' THEN
           CASE WHEN coalesce(d.hit_type, '') ILIKE '%bunt%' THEN 'SacBunt'
                WHEN regexp_matches(lower(coalesce(d.hit_type, '')), 'fly|popup|line') THEN 'SacFly' ELSE 'Sacrifice' END
         WHEN d.event_result = 'Other' THEN 'CatchersInterference'
         ELSE d.event_result END AS event_result,
    CASE WHEN d.exit_speed > 0 THEN d.exit_speed END AS exit_speed
  FROM dedup d LEFT JOIN player_map m ON m.source_name = d.batter_name AND m.source_team = coalesce(d.batter_team, '')
),
keyed AS (
  SELECT *,
    concat_ws('_', coalesce(CAST(game_date AS VARCHAR), 'nodate'), game_id, coalesce(CAST(inning AS VARCHAR), '?'),
              coalesce(top_bottom, '?'), coalesce(CAST(pa_of_inning AS VARCHAR), '?'), batter_name) AS pa_uid
  FROM named
),
ord AS (
  SELECT *,
    ROW_NUMBER() OVER w AS pa_pitch_seq,
    CASE WHEN LAG(pitch_uid) OVER w IS NULL THEN 0
         WHEN LAG(pitcher_name) OVER w IS DISTINCT FROM pitcher_name THEN 1
         WHEN pitch_of_pa IS NOT NULL AND LAG(pitch_of_pa) OVER w IS NOT NULL AND pitch_of_pa <> LAG(pitch_of_pa) OVER w + 1 THEN 1
         ELSE 0 END AS brk_,
    FIRST_VALUE(pitch_of_pa) OVER w AS first_no_
  FROM keyed WINDOW w AS (PARTITION BY pa_uid ORDER BY ${PA_ORDER})
),
cnt AS (
  SELECT *,
    CAST(SUM(brk_) OVER w AS INTEGER) AS seg_,
    CAST(coalesce(SUM(CASE WHEN pitch_call = 'BallCalled' THEN 1 ELSE 0 END) OVER wp, 0) AS INTEGER) AS rb_,
    CAST(least(2, coalesce(SUM(CASE WHEN pitch_call IN ('StrikeCalled','StrikeSwinging','FoulBall') THEN 1 ELSE 0 END) OVER wp, 0)) AS INTEGER) AS rs_
  FROM ord WINDOW w AS (PARTITION BY pa_uid ORDER BY pa_pitch_seq), wp AS (PARTITION BY pa_uid ORDER BY pa_pitch_seq ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)
),
-- The replayed count is trustworthy only when the PA starts at pitch 1 and nothing is missing before this pitch.
cnt2 AS (
  SELECT * EXCLUDE (balls, strikes, brk_, first_no_),
    coalesce(balls, CASE WHEN seg_ = 0 AND coalesce(first_no_, 1) = 1 AND rb_ <= 3 THEN rb_ END) AS balls,
    coalesce(strikes, CASE WHEN seg_ = 0 AND coalesce(first_no_, 1) = 1 AND rb_ <= 3 THEN rs_ END) AS strikes,
    (balls IS NULL OR strikes IS NULL) AND seg_ = 0 AND coalesce(first_no_, 1) = 1 AND rb_ <= 3 AS count_reconstructed,
    seg_ = 0 AND coalesce(first_no_, 1) = 1 AND balls IS NOT NULL AND strikes IS NOT NULL AND (balls <> rb_ OR strikes <> rs_) AS count_conflict,
    greatest(abs(plate_loc_side) / ${ZONE.halfWidth}, abs(plate_loc_height - ${ZMID}) / ${ZHALF}) AS zd_,
    plate_loc_side * CASE batter_side WHEN 'R' THEN -1 WHEN 'L' THEN 1 END AS inside_offset
  FROM cnt
),
flag AS (
  SELECT * EXCLUDE (rb_, rs_, no_decision_, zd_),
    CASE WHEN balls IS NOT NULL AND strikes IS NOT NULL THEN CAST(balls AS VARCHAR) || '-' || CAST(strikes AS VARCHAR) END AS count_str,
    CASE WHEN balls IS NULL OR strikes IS NULL THEN NULL
         WHEN balls = 0 AND strikes = 0 THEN 'First Pitch'
         WHEN balls = 3 AND strikes = 2 THEN 'Full'
         WHEN balls > strikes THEN 'Hitter Ahead'
         WHEN strikes > balls THEN 'Pitcher Ahead'
         ELSE 'Even' END AS count_bucket,
    coalesce(strikes = 2, FALSE) AS two_strikes,
    CASE WHEN on_1b IS NULL THEN NULL
         ELSE (CASE WHEN on_1b THEN '1' ELSE '-' END) || (CASE WHEN on_2b THEN '2' ELSE '-' END) || (CASE WHEN on_3b THEN '3' ELSE '-' END) END AS base_state,
    CASE WHEN on_1b IS NULL THEN NULL ELSE on_2b OR on_3b END AS risp,
    CASE WHEN pitch_type IN ('FF','SI','FC') THEN 'Fastball'
         WHEN pitch_type IN ('SL','ST','CU') THEN 'Breaking'
         WHEN pitch_type IN ('CH','FS','KN') THEN 'Offspeed'
         WHEN pitch_type IS NULL THEN NULL ELSE 'Other' END AS pitch_group,
    CASE WHEN pitch_type IN ('FF','SI','FC') THEN 'H' WHEN pitch_type IN ('SL','ST','CU','CH','FS','KN') THEN 'S' END AS hard_soft,
    NOT no_decision_ AS is_decision,
    pitch_call IN ${SWINGS} AS is_swing,
    NOT no_decision_ AND pitch_call NOT IN ${SWINGS} AS is_take,
    pitch_call = 'StrikeSwinging' AS is_whiff,
    pitch_call IN ('FoulBall','InPlay') AS is_contact,
    pitch_call = 'FoulBall' AS is_foul,
    pitch_call = 'InPlay' AS is_in_play,
    pitch_call = 'StrikeCalled' AS is_called_strike,
    pitch_call = 'BallCalled' AS is_ball,
    -- Batted-ball quality: tracked exit velocity on a non-bunt ball in play.
    pitch_call = 'InPlay' AND exit_speed IS NOT NULL AND NOT is_bunt AS has_ev,
    zd_ IS NOT NULL AS has_loc,
    CASE WHEN zd_ IS NULL THEN NULL ELSE zd_ <= 1 END AS in_zone,
    CASE WHEN zd_ IS NULL THEN NULL WHEN zd_ <= 0.67 THEN 'Heart' WHEN zd_ <= 1.33 THEN 'Shadow' WHEN zd_ <= 2.0 THEN 'Chase' ELSE 'Waste' END AS attack_zone,
    CASE WHEN zd_ IS NULL THEN NULL
         WHEN zd_ <= 1 THEN (CASE WHEN plate_loc_height > ${THIRD_HI.toFixed(4)} THEN 0 WHEN plate_loc_height < ${THIRD_LO.toFixed(4)} THEN 2 ELSE 1 END) * 3
           + (CASE WHEN plate_loc_side < -${THIRD_X.toFixed(4)} THEN 0 WHEN plate_loc_side > ${THIRD_X.toFixed(4)} THEN 2 ELSE 1 END) + 1
         WHEN plate_loc_height >= ${ZMID} AND plate_loc_side < 0 THEN 11
         WHEN plate_loc_height >= ${ZMID} THEN 12
         WHEN plate_loc_side < 0 THEN 13 ELSE 14 END AS zone_cell,
    CASE WHEN plate_loc_height IS NULL THEN NULL WHEN plate_loc_height >= ${THIRD_HI.toFixed(4)} THEN 'Up' WHEN plate_loc_height <= ${THIRD_LO.toFixed(4)} THEN 'Down' ELSE 'Middle' END AS loc_vertical,
    CASE WHEN inside_offset IS NULL THEN NULL WHEN inside_offset >= ${THIRD_X.toFixed(4)} THEN 'In' WHEN inside_offset <= -${THIRD_X.toFixed(4)} THEN 'Away' ELSE 'Middle' END AS loc_horizontal_rel
  FROM cnt2
),
term AS (
  SELECT pa_uid,
    max(pa_pitch_seq) AS n_,
    arg_max(event_result, pa_pitch_seq) FILTER (WHERE event_result IS NOT NULL) AS ev_,
    arg_max(pa_result_hint, pa_pitch_seq) FILTER (WHERE pa_result_hint IS NOT NULL) AS hint_,
    arg_max(pitch_call, pa_pitch_seq) AS call_, arg_max(balls, pa_pitch_seq) AS b_, arg_max(strikes, pa_pitch_seq) AS s_,
    arg_min(pitch_call, pa_pitch_seq) AS first_call_,
    any_value(batter_name) AS bn_, any_value(game_date) AS gd_, any_value(game_id) AS gid_, any_value(inning) AS inn_, any_value(pa_of_inning) AS pin_,
    bool_or(is_intentional_ball) AS ib_,
    coalesce(max(seg_), 0) > 0 AS gap_,
    string_agg(coalesce(hard_soft, '?'), '' ORDER BY pa_pitch_seq) FILTER (WHERE pa_pitch_seq <= 3) AS hs3_
  FROM flag GROUP BY pa_uid
),
res AS (
  SELECT *, coalesce(ev_,
      CASE WHEN call_ IN ('StrikeCalled','StrikeSwinging') AND s_ = 2 THEN 'Strikeout'
           WHEN call_ = 'BallCalled' AND b_ = 3 THEN 'Walk'
           WHEN call_ = 'HitByPitch' THEN 'HitByPitch' END,
      CASE hint_ WHEN 'Other' THEN 'CatchersInterference' ELSE hint_ END, 'Incomplete') AS r_
  FROM term
),
pa AS (
  SELECT *,
    -- 1 = the hitter's most recent completed PA / game in the imported data.
    CAST(SUM(CASE WHEN r_ = 'Incomplete' THEN 0 ELSE 1 END) OVER (PARTITION BY bn_ ORDER BY gd_ DESC NULLS LAST, gid_ DESC, inn_ DESC, pin_ DESC, pa_uid ROWS UNBOUNDED PRECEDING) AS INTEGER) AS pa_recency,
    CAST(DENSE_RANK() OVER (PARTITION BY bn_ ORDER BY gd_ DESC NULLS LAST, gid_ DESC) AS INTEGER) AS game_recency
  FROM res
)
SELECT f.* EXCLUDE (seg_, on_1b, on_2b, on_3b, batter_name_raw, play_result_raw, kor_bb_raw, pa_result_hint, ingest_seq, row_idx, pitch_type_raw),
  f.seg_ AS pa_segment,
  CAST(p.n_ AS INTEGER) AS pa_pitch_count,
  f.pa_pitch_seq = p.n_ AS is_pa_terminal_pitch,
  p.r_ AS pa_result,
  p.r_ <> 'Incomplete' AS pa_is_complete,
  p.gap_ AS pa_has_gap,
  p.first_call_ AS pa_first_pitch_call,
  p.hs3_ AS pa_first3_hs,
  p.pa_recency, p.game_recency,
  p.r_ IN ('Single','Double','Triple','HomeRun') AS pa_is_hit,
  p.r_ = 'Strikeout' AS pa_is_k,
  p.r_ = 'Strikeout' AND p.call_ = 'StrikeCalled' AS pa_is_k_looking,
  p.r_ = 'Walk' AS pa_is_bb,
  p.r_ = 'Walk' AND p.ib_ AS pa_is_ibb,
  p.r_ = 'HitByPitch' AS pa_is_hbp,
  -- A bare "Sacrifice" with no batted-ball type is treated as a sacrifice fly (it counts against OBP).
  p.r_ IN ('SacFly','Sacrifice') AS pa_is_sf,
  p.r_ IN ('Single','Double','Triple','HomeRun','Out','Error','FieldersChoice','Strikeout') AS pa_is_ab,
  CASE p.r_ WHEN 'Single' THEN 1 WHEN 'Double' THEN 2 WHEN 'Triple' THEN 3 WHEN 'HomeRun' THEN 4 ELSE 0 END AS pa_total_bases,
  LAG(f.pitch_type) OVER s AS prev_pitch_type,
  LAG(f.pitch_group) OVER s AS prev_pitch_group,
  LAG(f.pitch_call) OVER s AS prev_pitch_call,
  LAG(f.is_swing) OVER s AS prev_is_swing,
  LAG(f.in_zone) OVER s AS prev_in_zone,
  LAG(f.loc_vertical) OVER s AS prev_loc_vertical,
  LAG(f.loc_horizontal_rel) OVER s AS prev_loc_horizontal_rel,
  LAG(f.plate_loc_side) OVER s AS prev_plate_loc_side,
  LAG(f.plate_loc_height) OVER s AS prev_plate_loc_height,
  f.rel_speed - LAG(f.rel_speed) OVER s AS velo_delta_from_prev,
  LAG(f.hard_soft, 2) OVER s || LAG(f.hard_soft) OVER s || f.hard_soft AS seq_hs_3,
  CAST(DENSE_RANK() OVER (PARTITION BY f.game_id, f.batter_name, f.pitcher_name ORDER BY f.inning, f.pa_of_inning) AS INTEGER) AS times_faced,
  LEAD(f.count_str) OVER s AS next_count_str,
  LEAD(f.pitch_type) OVER s AS next_pitch_type,
  LEAD(f.pitch_group) OVER s AS next_pitch_group
FROM flag f JOIN pa p USING (pa_uid)
WINDOW s AS (PARTITION BY f.pa_uid, f.seg_ ORDER BY f.pa_pitch_seq)
ORDER BY batter_name, game_date, pa_uid, f.pa_pitch_seq;
`;

/** Tables/views older versions created; dropped on rebuild to free memory. Derived data only. */
export const DROP_LEGACY_SQL = ["DROP VIEW IF EXISTS enriched_pitches_view", "DROP TABLE IF EXISTS pitches"];
