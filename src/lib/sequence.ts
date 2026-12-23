/**
 * Two- and three-pitch sequences. A sequence is consecutive tracked pitches of
 * one plate appearance to one pitcher with no missing pitch between them
 * (`pa_segment`). The statistic is always measured on the LAST pitch.
 *
 * The comparison is the same hitter's identical last pitches that were NOT
 * preceded by the setup. "Adjusted" re-weights that comparison to the same mix
 * of counts, pitcher hands and zone locations as the sequence itself.
 *
 * These are pitch-pair descriptions. Trajectories are not in the data, so
 * nothing here is, or is called, a measured tunnel.
 */
import type { Row } from "@/lib/ingest";
import { Binder, whereBound, type PitchFilter } from "@/lib/stats/filters";
import { metricCols, readMetric, type MetricId, type MetricValue } from "@/lib/stats/registry";

export const SEQ_METRICS: MetricId[] = ["pitches", "swing", "chase", "whiff", "contact", "hard_hit", "avg_ev"];
/** Rates the adjusted comparison supports. */
export const SEQ_RATES: MetricId[] = ["swing", "chase", "whiff", "contact", "hard_hit"];

type Run = (sql: string, params?: (string | number)[]) => Promise<Row[]>;

/** Everything except pitch-level fields: who and when applies to every pitch of the sequence. */
export function scopeOnly(f: PitchFilter): PitchFilter {
  const { team, batters, excludeBatters, dateFrom, dateTo, gameIds, excludeGameIds, lastPA, lastGames, paRange, gameRange, pitcherHand } = f;
  return Object.fromEntries(Object.entries({ team, batters, excludeBatters, dateFrom, dateTo, gameIds, excludeGameIds, lastPA, lastGames, paRange, gameRange, pitcherHand }).filter(([, v]) => v !== undefined)) as PitchFilter;
}

/** FROM/WHERE joining k consecutive pitches as p1…pk. */
function joined(steps: PitchFilter[], scope: PitchFilter, b: Binder): { from: string; where: string; last: string } {
  const k = steps.length;
  const last = `p${k}`;
  const from = [`enriched_pitches ${last}`, ...Array.from({ length: k - 1 }, (_, i) => k - 1 - i).map((n) => `JOIN enriched_pitches p${n} ON p${n}.pa_uid = p${n + 1}.pa_uid AND p${n}.pa_segment = p${n + 1}.pa_segment AND p${n}.pa_pitch_seq = p${n + 1}.pa_pitch_seq - 1`)].join(" ");
  const where = [whereBound(scope, b, `${last}.`), ...steps.map((s, i) => whereBound(s, b, `p${i + 1}.`))].join(" AND ");
  return { from, where, last };
}

export interface SequenceResult {
  matched: Row;
  /** Same last pitch, same scope, at least as deep in the at-bat, but a different setup. */
  other: Row;
  adjusted: Partial<Record<MetricId, { value: number; coverage: number; strata: string }>>;
  pas: number;
  results: { result: string; n: number }[];
  separation: { velo: number | null; vert: number | null; horz: number | null; ivb: number | null; hb: number | null; relSide: number | null; relHeight: number | null; n: number };
  pitchUids: string[];
}

const STRATA: [string, string][] = [
  ["count group, pitcher hand and zone location", "concat_ws('|', count_bucket, pitcher_throws, attack_zone)"],
  ["count group and in/out of the zone", "concat_ws('|', count_bucket, CAST(in_zone AS VARCHAR))"],
  ["count group", "count_bucket"],
];

export async function analyzeSequence(run: Run, steps: PitchFilter[], scope: PitchFilter): Promise<SequenceResult> {
  if (steps.length < 2 || steps.length > 3) throw new Error("A sequence is two or three pitches.");
  const k = steps.length;
  const b = new Binder();
  const j = joined(steps, scope, b);
  const uids = `SELECT ${j.last}.pitch_uid FROM ${j.from} WHERE ${j.where}`;
  const target = steps[k - 1];

  const q = async (select: string, inSeq: boolean, tail = "") => {
    const bb = new Binder();
    const jj = joined(steps, scope, bb);
    const sub = `SELECT ${jj.last}.pitch_uid FROM ${jj.from} WHERE ${jj.where}`;
    if (inSeq) return run(`SELECT ${select} FROM enriched_pitches WHERE pitch_uid IN (${sub}) ${tail}`, bb.params);
    const cond = `${whereBound(scope, bb)} AND ${whereBound(target, bb)}`;
    // The other group must also have k−1 tracked pitches before it, so first pitches never leak in.
    return run(
      `SELECT ${select} FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY pa_uid, pa_segment ORDER BY pa_pitch_seq) AS seg_pos_ FROM enriched_pitches) WHERE pitch_uid NOT IN (${sub}) AND ${cond} AND seg_pos_ >= ${k} ${tail}`,
      bb.params,
    );
  };

  const cols = metricCols([...SEQ_METRICS]);
  const [matched] = await q(cols, true);
  const [other] = await q(cols, false);
  const adjusted: SequenceResult["adjusted"] = {};
  for (const [label, expr] of STRATA) {
    const missing = SEQ_RATES.filter((m) => !adjusted[m]);
    if (!missing.length) break;
    const c = metricCols(missing);
    const mine = await q(`${expr} AS s, ${c}`, true, "GROUP BY 1");
    const theirs = new Map((await q(`${expr} AS s, ${c}`, false, "GROUP BY 1")).map((r) => [String(r.s), r]));
    for (const m of missing) {
      let w = 0;
      let covered = 0;
      let sum = 0;
      for (const r of mine) {
        const d = readMetric(r, m).den;
        w += d;
        const o = readMetric(theirs.get(String(r.s)), m);
        if (d && o.den >= 5) {
          covered += d;
          sum += d * o.value!;
        }
      }
      if (w > 0 && covered / w >= 0.7) adjusted[m] = { value: sum / covered, coverage: covered / w, strata: label };
    }
  }
  const results = (await q("pa_result AS result, count(DISTINCT pa_uid) AS n", true, "GROUP BY 1 ORDER BY 2 DESC")).map((r) => ({ result: String(r.result), n: Number(r.n) }));
  const [pas] = await q("count(DISTINCT pa_uid) AS n", true);
  const p = `p${k - 1}`;
  const l = j.last;
  const [sep] = await run(
    `SELECT count(*) AS n, avg(${l}.rel_speed - ${p}.rel_speed) AS velo, avg(${l}.plate_loc_height - ${p}.plate_loc_height) AS vert, avg(abs(${l}.plate_loc_side - ${p}.plate_loc_side)) AS horz,
      avg(${l}.induced_vert_break - ${p}.induced_vert_break) AS ivb, avg(abs(${l}.horz_break - ${p}.horz_break)) AS hb,
      avg(abs(${l}.rel_side - ${p}.rel_side)) AS rs, avg(abs(${l}.rel_height - ${p}.rel_height)) AS rh FROM ${j.from} WHERE ${j.where}`,
    b.params,
  );
  const b2 = new Binder();
  const j2 = joined(steps, scope, b2);
  void uids;
  const ids = await run(`SELECT ${j2.last}.pitch_uid AS id FROM ${j2.from} WHERE ${j2.where} ORDER BY ${j2.last}.game_date DESC LIMIT 2000`, b2.params);
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    matched, other, adjusted, pas: Number(pas.n), results,
    separation: { n: Number(sep.n), velo: n(sep.velo), vert: n(sep.vert), horz: n(sep.horz), ivb: n(sep.ivb), hb: n(sep.hb), relSide: n(sep.rs), relHeight: n(sep.rh) },
    pitchUids: ids.map((r) => String(r.id)),
  };
}

/** "What usually comes next" table: every observed type → type (→ type) sequence with its last-pitch metrics. */
export function commonSequencesSql(f: PitchFilter, len: 2 | 3, metrics: MetricId[], b: Binder, minimum = 1): string {
  const seq = len === 2 ? "prev_pitch_type || ' → ' || pitch_type" : "p2_ || ' → ' || prev_pitch_type || ' → ' || pitch_type";
  // The lag runs over whole PAs; filters apply to the last pitch only.
  const src = len === 2 ? "enriched_pitches" : "(SELECT *, LAG(pitch_type, 2) OVER (PARTITION BY pa_uid, pa_segment ORDER BY pa_pitch_seq) AS p2_ FROM enriched_pitches)";
  return `SELECT ${seq} AS seq, ${metricCols(metrics)}, count(DISTINCT pa_uid) AS pas FROM ${src} WHERE ${whereBound(f, b)} AND ${seq} IS NOT NULL GROUP BY 1 HAVING count(*) >= ${Math.trunc(minimum)}`;
}

export function seqMetric(r: SequenceResult, id: MetricId): { seq: MetricValue; other: MetricValue; adjusted: { value: number; coverage: number; strata: string } | null } {
  return { seq: readMetric(r.matched, id), other: readMetric(r.other, id), adjusted: r.adjusted[id] ?? null };
}
