"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { Button, Check, Drawer, ErrorNote, Segmented, Skeleton, Tag } from "@/components/ui";
import { Val } from "@/components/ui/metric";
import { PitchLegend, POINT_COLS, StrikeZonePlot, type PitchPoint, type View } from "@/components/viz/StrikeZone";
import { useQuery } from "@/hooks/useQuery";
import { CALL_LABEL, displayName, fmtDate, PITCH_TYPE_NAME, RESULT_LABEL } from "@/lib/baseball";
import { sqlStr } from "@/lib/stats/filters";
import { METRICS, metricCols, readMetric, type MetricId } from "@/lib/stats/registry";

export interface PitchSetTarget {
  title: string;
  sub?: ReactNode;
  /** Full condition over enriched_pitches, built by app code. */
  where: string;
  /** Pitches that count in the numerator; the rest are dimmed. */
  highlight?: string;
  metric?: MetricId;
}
type Target = { kind: "pa"; uid: string } | ({ kind: "set" } & PitchSetTarget);
const Ctx = createContext<{ openPa: (uid: string) => void; openSet: (t: PitchSetTarget) => void } | null>(null);

export function InspectorProvider({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<Target[]>([]);
  const openPa = useCallback((uid: string) => setStack((s) => [...s, { kind: "pa", uid }]), []);
  const openSet = useCallback((t: PitchSetTarget) => setStack([{ kind: "set", ...t }]), []);
  const value = useMemo(() => ({ openPa, openSet }), [openPa, openSet]);
  const top = stack.at(-1);
  return (
    <Ctx.Provider value={value}>
      {children}
      <Drawer
        wide open={Boolean(top)} onClose={() => setStack([])}
        title={<span className="flex items-center gap-2">{stack.length > 1 ? <Button size="sm" variant="ghost" onClick={() => setStack((s) => s.slice(0, -1))}><ArrowLeft aria-hidden /> Back</Button> : null}{top?.kind === "set" ? top.title : "Plate appearance"}</span>}
        sub={top?.kind === "set" ? top.sub : "Every pitch, in order"}
      >
        {top?.kind === "pa" ? <PaDetail uid={top.uid} /> : top ? <PitchSet key={top.where} t={top} /> : null}
      </Drawer>
    </Ctx.Provider>
  );
}
export function useInspector() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useInspector must be used inside <InspectorProvider>");
  return c;
}

export function ResultTag({ result }: { result: string | null }) {
  if (!result) return null;
  const tone = ["Single", "Double", "Triple", "HomeRun", "Walk", "HitByPitch"].includes(result) ? "good" : result === "Strikeout" ? "bad" : "neutral";
  return <Tag tone={tone}>{RESULT_LABEL[result] ?? result}</Tag>;
}

interface PaRow { pa_uid: string; game_date: string; batter_name: string; pitcher_name: string | null; pitcher_throws: string | null; pa_result: string | null; seq: string; n: number }
const LIMIT = 1500;
const PAGE = 40;

function PitchSet({ t }: { t: PitchSetTarget }) {
  const { openPa } = useInspector();
  const [view, setView] = useState<View>("catcher");
  const [vectors, setVectors] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [tab, setTab] = useState<"pa" | "pitches">("pa");
  const hl = t.highlight ?? "TRUE";
  const tot = useQuery(`SELECT count(*) AS n, count(DISTINCT pa_uid) AS pas, count(*) FILTER (WHERE has_loc) AS located, ${metricCols(t.metric ? [t.metric] : ["swing"])} FROM enriched_pitches WHERE ${t.where}`);
  const pts = useQuery<PitchPoint & { hl: boolean }>(`SELECT ${POINT_COLS}, coalesce(${hl}, FALSE) AS hl FROM enriched_pitches WHERE ${t.where} ORDER BY game_date DESC, pa_uid, pa_pitch_seq LIMIT ${LIMIT}`);
  const pas = useQuery<PaRow>(`WITH m AS (SELECT DISTINCT pa_uid FROM enriched_pitches WHERE ${t.where})
    SELECT pa_uid, CAST(any_value(game_date) AS VARCHAR) AS game_date, any_value(batter_name) AS batter_name, any_value(pitcher_name) AS pitcher_name, any_value(pitcher_throws) AS pitcher_throws, any_value(pa_result) AS pa_result, count(*) AS n,
      string_agg(coalesce(pitch_type, '?') || ' ' || CASE pitch_call WHEN 'StrikeCalled' THEN 'called' WHEN 'StrikeSwinging' THEN 'miss' WHEN 'FoulBall' THEN 'foul' WHEN 'InPlay' THEN 'in play' WHEN 'BallCalled' THEN 'ball' ELSE lower(pitch_call) END, ' → ' ORDER BY pa_pitch_seq) AS seq
    FROM enriched_pitches WHERE pa_uid IN (SELECT pa_uid FROM m) GROUP BY pa_uid ORDER BY any_value(game_date) DESC, any_value(game_id), any_value(inning) DESC, any_value(pa_of_inning) DESC LIMIT 1000`);
  const s = tot.data?.[0];
  const sides = new Set((pts.data ?? []).map((p) => p.batter_side));
  return (
    <div className="grid gap-6 p-5 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <Segmented label="Perspective" value={view} onChange={setView} options={[{ value: "catcher", label: "Catcher’s view" }, { value: "pitcher", label: "Pitcher’s view" }]} />
          <Check checked={vectors} onChange={setVectors}>Previous pitch</Check>
        </div>
        {pts.error ? <ErrorNote error={pts.error} retry={pts.retry} /> : pts.data ? <StrikeZonePlot pitches={pts.data} view={view} vectors={vectors} side={sides.size === 1 ? [...sides][0] : null} highlight={t.highlight ? (p) => (p as PitchPoint & { hl: boolean }).hl : undefined} onPitch={(p) => openPa(p.pa_uid)} /> : <Skeleton className="aspect-[8/9] h-auto" />}
        <PitchLegend />
        {s && Number(s.n) > LIMIT ? <p className="text-sm text-ink-2">The plot shows the {LIMIT.toLocaleString()} most recent pitches.</p> : null}
        {s && Number(s.located) < Number(s.n) ? <p className="text-sm text-ink-2">{(Number(s.n) - Number(s.located)).toLocaleString()} without a tracked location are not plotted.</p> : null}
      </div>
      <div className="min-w-0 space-y-3">
        {s ? (
          <p className="num">
            <strong>{Number(s.n).toLocaleString()}</strong> pitches in <strong>{Number(s.pas).toLocaleString()}</strong> plate appearances
            {t.metric && METRICS[t.metric].kind !== "count" ? <> · {METRICS[t.metric].name} <strong><Val v={readMetric(s, t.metric)} /></strong></> : null}
          </p>
        ) : null}
        <Segmented label="List" value={tab} onChange={setTab} options={[{ value: "pa", label: "Plate appearances" }, { value: "pitches", label: "Pitches" }]} />
        {tab === "pa" ? (
          pas.error ? <ErrorNote error={pas.error} /> : pas.data ? (
            <ul className="divide-y divide-line border-y border-line">
              {pas.data.slice(0, shown).map((p) => (
                <li key={p.pa_uid}>
                  <button type="button" onClick={() => openPa(p.pa_uid)} className="w-full px-1 py-2 text-left hover:bg-surface-2">
                    <span className="flex items-center justify-between gap-2 text-sm"><span className="truncate"><strong className="font-medium">{displayName(p.batter_name)}</strong> <span className="text-ink-2">vs {displayName(p.pitcher_name)} ({p.pitcher_throws ?? "?"}HP), {fmtDate(p.game_date)}</span></span><ResultTag result={p.pa_result} /></span>
                    <span className="block truncate text-[13px] text-ink-3">{p.seq}</span>
                  </button>
                </li>
              ))}
              {!pas.data.length ? <li className="py-6 text-sm text-ink-2">No plate appearances match.</li> : null}
            </ul>
          ) : <Skeleton className="h-72" />
        ) : pts.data ? (
          <div className="overflow-x-auto">
            <table className="tbl"><thead><tr><th>Date</th><th className="l">Hitter</th><th>Count</th><th className="l">Pitch</th><th>Velo</th><th className="l">Zone</th><th className="l">Result</th></tr></thead>
              <tbody>{pts.data.slice(0, shown).map((p) => (
                <tr key={p.pitch_uid} onClick={() => openPa(p.pa_uid)} className="cursor-pointer">
                  <td>{fmtDate(p.game_date)}</td><td className="l">{displayName(p.batter_name)}</td><td>{p.count_str ?? "—"}</td><td className="l">{PITCH_TYPE_NAME[p.pitch_type ?? ""] ?? "—"}</td><td>{p.rel_speed?.toFixed(1) ?? "—"}</td><td className="l">{p.attack_zone ?? "—"}</td><td className="l">{CALL_LABEL[p.pitch_call]}</td>
                </tr>))}
              </tbody></table>
          </div>
        ) : null}
        {(tab === "pa" ? pas.data : pts.data) && (tab === "pa" ? pas.data! : pts.data!).length > shown ? <Button size="sm" onClick={() => setShown((x) => x + PAGE * 2)}>Show more</Button> : null}
      </div>
    </div>
  );
}

type Detail = PitchPoint & { outs: number | null; inning: number; top_bottom: string | null; base_state: string | null; velo_delta_from_prev: number | null; induced_vert_break: number | null; horz_break: number | null; loc_vertical: string | null; loc_horizontal_rel: string | null; pa_has_gap: boolean; pa_is_complete: boolean; count_reconstructed: boolean };
function PaDetail({ uid }: { uid: string }) {
  const q = useQuery<Detail>(`SELECT ${POINT_COLS}, outs, inning, top_bottom, base_state, velo_delta_from_prev, induced_vert_break, horz_break, loc_vertical, loc_horizontal_rel, pa_has_gap, pa_is_complete, count_reconstructed FROM enriched_pitches WHERE pa_uid = ${sqlStr(uid)} ORDER BY pa_pitch_seq`);
  if (q.error) return <div className="p-5"><ErrorNote error={q.error} /></div>;
  if (!q.data) return <Skeleton className="m-5 h-96" />;
  const f = q.data[0];
  if (!f) return <p className="p-5">This plate appearance is not in the current dataset.</p>;
  const f1 = (v: number | null) => (v === null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(1)}`);
  return (
    <div className="space-y-4 p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <strong className="text-base">{displayName(f.batter_name)}</strong> <span className="text-ink-2">({f.batter_side ?? "?"}HH) vs {displayName(f.pitcher_name)} ({f.pitcher_throws ?? "?"}HP)</span> <ResultTag result={f.pa_result} />
        <span className="text-sm text-ink-2">{fmtDate(f.game_date)} · {f.top_bottom} {f.inning} · {f.outs ?? "?"} out{f.base_state ? ` · bases ${f.base_state}` : ""}</span>
      </div>
      {f.pa_has_gap ? <p className="text-sm text-warn">A pitch is missing from this plate appearance. Sequence statistics do not cross the gap.</p> : null}
      {!f.pa_is_complete ? <p className="text-sm text-warn">No final result was recorded, so this does not count as a completed plate appearance.</p> : null}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
        <div><StrikeZonePlot pitches={q.data} numbered side={f.batter_side} /><p className="mt-1 text-center text-sm text-ink-3">Catcher’s view, pitches numbered in order</p></div>
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>#</th><th>Count</th><th className="l">Pitch</th><th>Velo</th><th>vs prev</th><th>IVB / HB</th><th className="l">Location</th><th className="l">Result</th></tr></thead>
            <tbody>
              {q.data.map((r) => (
                <tr key={r.pitch_uid}>
                  <td>{r.pa_pitch_seq}</td><td>{r.count_str ?? "—"}{r.count_reconstructed ? "*" : ""}</td><td className="l">{PITCH_TYPE_NAME[r.pitch_type ?? ""] ?? "—"}</td><td>{r.rel_speed?.toFixed(1) ?? "—"}</td><td>{r.velo_delta_from_prev === null ? "" : f1(r.velo_delta_from_prev)}</td>
                  <td>{r.induced_vert_break === null ? "—" : `${r.induced_vert_break.toFixed(0)} / ${r.horz_break?.toFixed(0) ?? "—"}`}</td>
                  <td className="l">{r.loc_vertical ? `${r.loc_vertical} ${r.loc_horizontal_rel?.toLowerCase()}, ${r.attack_zone}` : "Not tracked"}</td>
                  <td className="l">
                    {CALL_LABEL[r.pitch_call]}{r.is_pa_terminal_pitch && r.pa_result ? ` → ${RESULT_LABEL[r.pa_result] ?? r.pa_result}` : ""}{r.exit_speed ? ` · ${r.exit_speed.toFixed(0)} mph${r.launch_angle !== null ? ` / ${r.launch_angle.toFixed(0)}°` : ""}` : ""}
                    {r.video_url ? /^https?:\/\//.test(r.video_url) ? <a className="ml-2 inline-flex items-center gap-1 text-accent underline" href={r.video_url} target="_blank" rel="noreferrer">Video <ExternalLink className="size-3.5" aria-hidden /></a> : <span className="ml-2 text-ink-3">Clip {r.video_url}</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {q.data.some((r) => r.count_reconstructed) ? <p className="mt-2 text-sm text-ink-3">* Count was missing from the file and rebuilt from the earlier pitches.</p> : null}
        </div>
      </div>
    </div>
  );
}
