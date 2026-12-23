"use client";

import { useMemo, useState } from "react";
import { Segmented } from "@/components/ui";
import { COUNTS } from "@/lib/baseball";
import { diffFill, GROUP_COLOR, rampFill } from "@/lib/color";
import type { Row } from "@/lib/ingest";
import type { Split } from "@/lib/profile";
import { fmtDiff, fmtMetric, fmtSample, fmtValue, METRICS, readMetric, type MetricId } from "@/lib/stats/registry";
import { cn } from "@/lib/utils";

export type CountMode = "raw" | "diff";
export const COUNT_METRICS: MetricId[] = ["swing", "zone_swing", "heart_swing", "freeze", "chase", "whiff", "contact", "called_strike", "hard_hit", "avg_ev", "zone_seen"];

/** 4 × 3 grid: balls across, strikes down. */
export function CountMatrix({ splits, metric, mode, minN, onPick, active, compact }: { splits: Map<string, Split>; metric: MetricId; mode: CountMode; minN: number; onPick?: (count: string) => void; active?: string | null; compact?: boolean }) {
  return (
    <div className="grid grid-cols-[auto_repeat(4,minmax(0,1fr))] gap-1 sm:gap-1.5">
      <span />
      {[0, 1, 2, 3].map((b) => <span key={b} className="text-center text-[13px] text-ink-2">{b} ball{b === 1 ? "" : "s"}</span>)}
      {[0, 1, 2].map((s) => (
        <Row3 key={s} label={`${s} strike${s === 1 ? "" : "s"}`}>
          {[0, 1, 2, 3].map((b) => {
            const c = `${b}-${s}`;
            const sp = splits.get(c);
            const v = readMetric(sp?.me, metric), t = readMetric(sp?.mates, metric);
            const d = v.value !== null && t.value !== null ? v.value - t.value : null;
            const low = v.den < minN;
            const Tag = onPick ? "button" : "div";
            return (
              <Tag key={c} type={onPick ? "button" : undefined} onClick={onPick ? () => onPick(c) : undefined} title={`${c}: ${METRICS[metric].name} ${fmtMetric(v)}${t.value !== null ? ` · teammates ${fmtMetric(t)}` : ""}${low ? ` · under ${minN} chances` : ""}`}
                className={cn("flex min-w-0 flex-col items-stretch rounded-md border p-1.5 text-left sm:p-2", compact ? "min-h-[74px]" : "min-h-[104px]", active === c ? "border-ink" : "border-line", onPick && "hover:border-ink-2", low && "border-dashed")}
                style={{ background: v.value === null ? "transparent" : low ? "var(--surface-2)" : mode === "diff" ? diffFill(metric, d) : rampFill(METRICS[metric].format === "mph" ? (v.value - 70) / 30 : v.value * 0.9) }}>
                <span className="num text-[13px] font-medium">{c}</span>
                <span className={cn("num mt-auto truncate font-semibold leading-tight", compact ? "text-base sm:text-lg" : "text-base sm:text-2xl", low && "text-ink-2")}>{mode === "diff" ? (d === null ? "—" : fmtDiff(metric, d).replace(" pp", "").replace(" mph", "")) : fmtValue(metric, v.value, 0).replace(" mph", "")}</span>
                <span className={cn("num truncate text-[11px] sm:text-[12px]", low && "text-ink-2")}>{v.value === null ? "no chances" : METRICS[metric].kind === "mean" ? `n ${v.den}` : fmtSample(v)}{!compact && t.value !== null ? <span className="hidden xl:inline"> · tm {fmtValue(metric, t.value, 0).replace(" mph", "")}</span> : null}</span>
              </Tag>
            );
          })}
        </Row3>
      ))}
    </div>
  );
}
function Row3({ label, children }: { label: string; children: React.ReactNode }) {
  return <><span className="flex w-11 items-center sm:w-14 text-[13px] text-ink-2">{label}</span>{children}</>;
}

/** Family mix per count: pitches received there, or the pitch that came next. */
export function CountMix({ rows, minN, onPick }: { rows: { count: string; family: string; n: number }[]; minN: number; onPick?: (c: string) => void }) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[auto_repeat(4,minmax(0,1fr))] gap-1 sm:gap-1.5">
        <span />{[0, 1, 2, 3].map((b) => <span key={b} className="text-center text-[13px] text-ink-2">{b} ball{b === 1 ? "" : "s"}</span>)}
        {[0, 1, 2].map((s) => <Row3 key={s} label={`${s} strike${s === 1 ? "" : "s"}`}>{[0, 1, 2, 3].map((b) => {
          const c = `${b}-${s}`;
          const fam = ["Fastball", "Breaking", "Offspeed"].map((f) => ({ f, n: rows.find((r) => r.count === c && r.family === f)?.n ?? 0 }));
          const tot = fam.reduce((a, x) => a + x.n, 0);
          return (
            <button key={c} type="button" onClick={() => onPick?.(c)} title={`${c}: ${fam.map((x) => `${x.f} ${x.n}/${tot}`).join(", ")}`} className={cn("flex min-h-[104px] flex-col rounded-md border border-line p-2 text-left hover:border-ink-2", tot < minN && "border-dashed opacity-70")}>
              <span className="num flex justify-between text-[13px] text-ink-2"><span className="font-medium">{c}</span><span className="text-ink-3">n {tot}</span></span>
              <span className="mt-auto space-y-1">{fam.map((x) => <span key={x.f} className="flex items-center gap-1.5"><span className="h-2.5 flex-1 bg-surface-2"><span className="block h-full rounded-r-sm" style={{ width: `${tot ? (x.n / tot) * 100 : 0}%`, background: GROUP_COLOR[x.f] }} /></span><span className="num w-8 text-right text-[12px]">{tot ? `${Math.round((x.n / tot) * 100)}%` : "—"}</span></span>)}</span>
            </button>
          );
        })}</Row3>)}
      </div>
      <p className="flex flex-wrap gap-4 text-[13px] text-ink-2">{["Fastball", "Breaking", "Offspeed"].map((g) => <span key={g} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: GROUP_COLOR[g] }} />{g}</span>)}</p>
    </div>
  );
}

export type ReachMode = "k" | "bb" | "obp";
/**
 * Reached-count results: one row per plate appearance and count, so repeated
 * two-strike fouls never count twice. `me` splits the hitter from teammates.
 */
export const reachedSql = (where: string, me: string) => `WITH r AS (SELECT DISTINCT pa_uid, count_str, ${me} AS me, pa_is_k, pa_is_bb, pa_is_hit, pa_is_hbp, pa_is_ab FROM enriched_pitches WHERE ${where} AND pa_is_complete AND count_str IS NOT NULL)
  SELECT count_str AS c, me, count(*) AS reached, count(*) FILTER (WHERE pa_is_k) AS k, count(*) FILTER (WHERE pa_is_bb) AS bb, count(*) FILTER (WHERE pa_is_hit OR pa_is_bb OR pa_is_hbp) AS ob, count(*) FILTER (WHERE pa_is_hit) AS h, count(*) FILTER (WHERE pa_is_ab) AS ab FROM r GROUP BY ALL`;
export const flowSql = (where: string) => `SELECT count_str AS src, coalesce(next_count_str, CASE WHEN is_pa_terminal_pitch AND pa_is_complete THEN 'end' END) AS dst, count(*) AS n FROM enriched_pitches WHERE ${where} AND count_str IS NOT NULL GROUP BY 1, 2 HAVING dst IS NOT NULL`;

export function CountFlow({ reached, flow, onPick }: { reached: Row[]; flow: Row[]; onPick?: (c: string) => void }) {
  const [mode, setMode] = useState<ReachMode>("k");
  const { nodes, edges, max, starts } = useMemo(() => {
    const nodes = COUNTS.map((c) => ({ c, me: reached.find((r) => r.c === c && r.me), tm: reached.find((r) => r.c === c && !r.me) }));
    const edges = flow.filter((f) => f.src !== f.dst && f.dst !== "end").map((f) => ({ src: String(f.src), dst: String(f.dst), n: Number(f.n) }));
    return { nodes, edges, max: Math.max(1, ...edges.map((e) => e.n)), starts: Number(nodes[0].me?.reached ?? 0) };
  }, [reached, flow]);
  const CW = 210, RH = 116, NW = 148, NH = 72;
  const pos = (c: string) => ({ x: 8 + Number(c[0]) * CW, y: 8 + Number(c[2]) * RH });
  const val = (r: Row | undefined) => (r && Number(r.reached) ? Number(r[mode === "obp" ? "ob" : mode]) / Number(r.reached) : null);
  const metric: MetricId = mode === "k" ? "k" : mode === "bb" ? "bb" : "obp";
  const p = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
  return (
    <div className="space-y-3">
      <Segmented label="Outcome" value={mode} onChange={setMode} options={[{ value: "k", label: "Strikeout from here" }, { value: "bb", label: "Walk from here" }, { value: "obp", label: "On base from here" }]} />
      <div className="overflow-x-auto">
        <svg data-chart viewBox={`0 0 ${16 + 3 * CW + NW} ${16 + 2 * RH + NH}`} className="block min-w-[720px] max-w-[980px]" role="group" aria-label="How plate appearances move between counts">
          {edges.map((e) => {
            const a = pos(e.src), b = pos(e.dst), hz = a.y === b.y;
            const l = hz ? { x1: a.x + NW, y1: a.y + NH / 2, x2: b.x, y2: b.y + NH / 2 } : { x1: a.x + NW / 2, y1: a.y + NH, x2: b.x + NW / 2, y2: b.y };
            return (
              <g key={e.src + e.dst}><title>{`${e.src} to ${e.dst}: ${e.n} times`}</title>
                <line {...l} stroke="var(--line-strong)" strokeWidth={1.5 + (e.n / max) * 10} />
                <text x={hz ? (l.x1 + l.x2) / 2 : l.x1 + 12} y={hz ? l.y1 - 10 : (l.y1 + l.y2) / 2 + 4} textAnchor={hz ? "middle" : "start"} fontSize={12} fill="var(--ink-2)" className="num">{e.n}</text>
              </g>
            );
          })}
          {nodes.map(({ c, me, tm }) => {
            const q = pos(c), v = val(me), t = val(tm);
            return (
              <g key={c} onClick={() => onPick?.(c)} className={onPick ? "cursor-pointer" : undefined}>
                <title>{me ? `${c}: reached in ${me.reached} of ${starts} plate appearances. ${me.k} strikeouts, ${me.bb} walks, ${me.h} hits.` : `${c}: never reached`}</title>
                <rect x={q.x} y={q.y} width={NW} height={NH} rx={6} fill="var(--surface-2)" />
                <rect x={q.x} y={q.y} width={NW} height={NH} rx={6} fill={v !== null && t !== null && Number(me!.reached) >= 10 ? diffFill(metric, v - t) : "var(--surface-2)"} stroke="var(--line-strong)" />
                <text x={q.x + 10} y={q.y + 20} fontSize={14} fontWeight={700} fill="var(--ink)">{c}</text>
                <text x={q.x + NW - 10} y={q.y + 20} textAnchor="end" fontSize={12} fill="var(--ink-2)">{me ? `${me.reached} PA` : "—"}</text>
                <text x={q.x + 10} y={q.y + 46} fontSize={19} fontWeight={600} fill="var(--ink)">{p(v)}</text>
                <text x={q.x + 10} y={q.y + 63} fontSize={12} fill="var(--ink-2)">teammates {p(t)}</text>
              </g>
            );
          })}
        </svg>
      </div>
      <p className="max-w-[80ch] text-sm text-ink-2">Each box counts a plate appearance once, no matter how many two-strike fouls it had, and shows how it eventually ended. This differs from the matrix, which measures the pitches thrown in that count. Line width is how often he moved along that path.</p>
    </div>
  );
}
