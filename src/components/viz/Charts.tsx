"use client";

import { useState, type ReactNode } from "react";
import { useWidth } from "@/hooks/useWidth";
import { fmtDate } from "@/lib/baseball";
import { enough, fmtMetric, fmtSample, fmtValue, METRICS, type MetricId, type MetricValue } from "@/lib/stats/registry";
import { cn } from "@/lib/utils";

/** Round axis ticks covering [lo, hi]. */
export function ticks(lo: number, hi: number, n = 5): number[] {
  const raw = (hi - lo || 1) / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-6; v += step) out.push(Number(v.toFixed(10)));
  return out;
}
export const tickLabel = (id: MetricId, v: number) => (METRICS[id].format === "pct" ? `${+(v * 100).toFixed(1)}%` : METRICS[id].format === "pp" ? `${+(v * 100).toFixed(1)}` : METRICS[id].format === "avg" ? fmtValue(id, v) : String(+v.toFixed(1)));

export interface BarItem {
  key: string;
  label: ReactNode;
  value: MetricValue;
  ref?: MetricValue | null;
  color?: string;
  onClick?: () => void;
  muted?: boolean;
}
/** Horizontal bars with a tick for the comparison group. Values and samples are always written out. */
export function Bars({ items, refLabel = "Teammates", max, labelWidth = 118 }: { items: BarItem[]; refLabel?: string; max?: number; labelWidth?: number }) {
  if (!items.length) return <p className="text-sm text-ink-2">Nothing to show for these filters.</p>;
  const id = items[0].value.id;
  const vals = items.flatMap((i) => [i.value.value, i.ref?.value]).filter((v): v is number => typeof v === "number");
  const ev = METRICS[id].format === "mph";
  const lo = ev ? Math.min(70, ...vals) - 2 : Math.min(0, ...vals);
  const hi = max ?? Math.max(...vals, lo + 0.01) * (ev ? 1 : 1.05);
  const pos = (v: number) => `${Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100))}%`;
  const hasRef = items.some((i) => i.ref && i.ref.value !== null);
  return (
    <div className="space-y-1.5">
      {hasRef ? <p className="flex items-center gap-1.5 text-[13px] text-ink-3"><span className="inline-block h-3.5 w-0.5 bg-ink" /> {refLabel}{ev ? <span>· scale starts at {Math.round(lo)} mph</span> : null}</p> : null}
      <ul className="space-y-1">
        {items.map((i) => {
          const low = !enough(i.value);
          const body = (
            <>
              <span className="truncate text-left text-sm" style={{ width: labelWidth }}>{i.label}</span>
              <span className="relative h-5 min-w-8 flex-1 bg-surface-2">
                {i.value.value !== null ? <span className={cn("absolute inset-y-0 left-0 rounded-r", (low || i.muted) && "opacity-45")} style={{ width: pos(i.value.value), background: i.color ?? "var(--mark)" }} /> : null}
                {i.ref && i.ref.value !== null ? <span className="absolute -inset-y-0.5 w-0.5 bg-ink ring-1 ring-surface" style={{ left: pos(i.ref.value) }} /> : null}
              </span>
              <span className={cn("num w-[118px] text-right text-sm", low && "italic text-ink-2")}>{fmtValue(id, i.value.value)} <span className="text-[12px] text-ink-3">{METRICS[id].kind === "mean" ? `(${i.value.den})` : fmtSample(i.value)}</span></span>
            </>
          );
          const title = `${METRICS[id].name}: ${fmtMetric(i.value)}${i.ref ? ` · ${refLabel} ${fmtMetric(i.ref)}` : ""}${low ? " · small sample" : ""}`;
          return <li key={i.key}>{i.onClick ? <button type="button" title={title} onClick={i.onClick} className="flex w-full items-center gap-2.5 rounded py-0.5 hover:bg-surface-2">{body}</button> : <div title={title} className="flex items-center gap-2.5 py-0.5">{body}</div>}</li>;
        })}
      </ul>
    </div>
  );
}

export interface Share { label: string; n: number; color: string; onClick?: () => void }
/** One stacked bar with a gap between parts and a labeled key. */
export function ShareBar({ items, unit = "pitches" }: { items: Share[]; unit?: string }) {
  const total = items.reduce((s, i) => s + i.n, 0);
  if (!total) return <p className="text-sm text-ink-2">No {unit}.</p>;
  return (
    <div className="space-y-2">
      <div className="flex h-5 gap-0.5 overflow-hidden rounded">{items.filter((i) => i.n).map((i) => <span key={i.label} style={{ flex: i.n, background: i.color }} title={`${i.label}: ${i.n}/${total}`} />)}</div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {items.filter((i) => i.n).map((i) => {
          const t = <><span className="size-2.5 rounded-full" style={{ background: i.color }} />{i.label} <span className="num">{((i.n / total) * 100).toFixed(1)}% <span className="text-ink-3">({i.n}/{total})</span></span></>;
          return <li key={i.label}>{i.onClick ? <button type="button" onClick={i.onClick} className="inline-flex items-center gap-1.5 hover:underline">{t}</button> : <span className="inline-flex items-center gap-1.5">{t}</span>}</li>;
        })}
      </ul>
    </div>
  );
}

export interface LineSeries {
  name: string;
  color: string;
  points: { x: number; value: MetricValue; date: string | null; from?: string | null }[];
}
/** Rolling lines on one axis with a crosshair readout, reference lines and dated notes. */
export function LineChart({ series, id, refs = [], marks = [], xLabel, height = 280, title }: { series: LineSeries[]; id: MetricId; refs?: { label: string; value: number }[]; marks?: { x: number; label: string }[]; xLabel: string; height?: number; title: string }) {
  const { ref, width } = useWidth<HTMLDivElement>();
  const [hx, setHx] = useState<number | null>(null);
  const all = series.flatMap((s) => s.points.filter((p) => p.value.value !== null));
  if (!all.length) return <p className="py-6 text-sm text-ink-2">Not enough plate appearances to fill one window with these filters.</p>;
  const vals = [...all.map((p) => p.value.value!), ...refs.map((r) => r.value)];
  const span = Math.max(...vals) - Math.min(...vals) || 0.1;
  let lo = Math.min(...vals) - span * 0.12;
  const hi = Math.max(...vals) + span * 0.12;
  if (METRICS[id].format === "pct") lo = Math.max(0, lo);
  const x0 = Math.min(...all.map((p) => p.x));
  const x1 = Math.max(...all.map((p) => p.x), x0 + 1);
  const L = 48, R = 14, T = 14, B = 36;
  const X = (x: number) => L + ((x - x0) / (x1 - x0)) * (width - L - R);
  const Y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (height - T - B);
  const at = hx === null ? null : series.map((s) => ({ s, p: s.points.reduce<LineSeries["points"][number] | null>((b, p) => (!b || Math.abs(p.x - hx) < Math.abs(b.x - hx) ? p : b), null) })).filter((q) => q.p && Math.abs(q.p.x - hx) <= Math.max(1, (x1 - x0) / 40));
  return (
    <div ref={ref} className="relative">
      <svg data-chart viewBox={`0 0 ${width} ${height}`} width="100%" height={height} role="img" aria-label={title} className="block" tabIndex={0}
        onMouseMove={(e) => { const b = e.currentTarget.getBoundingClientRect(); setHx(Math.round(x0 + ((e.clientX - b.left - L) / (width - L - R)) * (x1 - x0))); }}
        onMouseLeave={() => setHx(null)} onBlur={() => setHx(null)}
        onKeyDown={(e) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); setHx((h) => Math.max(x0, Math.min(x1, (h ?? x1) + (e.key === "ArrowLeft" ? -1 : 1)))); } }}>
        {ticks(lo, hi, 4).map((t) => <g key={t}><line x1={L} x2={width - R} y1={Y(t)} y2={Y(t)} stroke="var(--line)" /><text x={L - 7} y={Y(t) + 4} textAnchor="end" fontSize={12} fill="var(--ink-3)">{tickLabel(id, t)}</text></g>)}
        {ticks(x0, x1, Math.max(3, Math.floor(width / 130))).filter((t) => Number.isInteger(t)).map((t) => <text key={t} x={X(t)} y={height - 18} textAnchor="middle" fontSize={12} fill="var(--ink-3)">{t}</text>)}
        <text x={(L + width - R) / 2} y={height - 3} textAnchor="middle" fontSize={12} fill="var(--ink-3)">{xLabel}</text>
        {marks.filter((m) => m.x >= x0 && m.x <= x1).map((m, i) => <g key={`${m.x}${i}`}><line x1={X(m.x)} x2={X(m.x)} y1={T} y2={height - B} stroke="var(--warn)" strokeWidth={1.25} /><circle cx={X(m.x)} cy={T} r={5} fill="var(--warn)"><title>{m.label}</title></circle></g>)}
        {refs.map((r) => <line key={r.label} x1={L} x2={width - R} y1={Y(r.value)} y2={Y(r.value)} stroke="var(--ink-2)" strokeWidth={1.5} strokeDasharray="6 4" />)}
        {series.map((s) => <path key={s.name} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" d={s.points.filter((p) => p.value.value !== null).map((p, i) => `${i ? "L" : "M"}${X(p.x).toFixed(1)} ${Y(p.value.value!).toFixed(1)}`).join("")} />)}
        {series.map((s) => (s.points.length === 1 ? <circle key={s.name} cx={X(s.points[0].x)} cy={Y(s.points[0].value.value!)} r={4} fill={s.color} /> : null))}
        {refs.map((r) => <text key={r.label} x={width - R} y={Y(r.value) - 5} textAnchor="end" fontSize={12} fill="var(--ink-2)" stroke="var(--surface)" strokeWidth={3} paintOrder="stroke">{r.label} {fmtValue(id, r.value)}</text>)}
        {at?.length ? <line x1={X(at[0].p!.x)} x2={X(at[0].p!.x)} y1={T} y2={height - B} stroke="var(--ink-3)" /> : null}
        {at?.map(({ s, p }) => <circle key={s.name} cx={X(p!.x)} cy={Y(p!.value.value!)} r={5} fill={s.color} stroke="var(--surface)" strokeWidth={2} />)}
      </svg>
      {at?.length ? (
        <div className="pointer-events-none absolute top-1 z-10 rounded-md border border-line-strong bg-surface-2 px-3 py-2 text-[13px] shadow-lg" style={X(at[0].p!.x) > width / 2 ? { left: L + 4 } : { right: R + 4 }}>
          {at.map(({ s, p }) => <p key={s.name} className="num flex items-center gap-1.5"><span className="h-0.5 w-3" style={{ background: s.color }} /><span className="text-ink-2">{s.name}</span> <strong>{fmtMetric(p!.value)}</strong></p>)}
          <p className="text-ink-3">{at[0].p!.from ? `${fmtDate(at[0].p!.from)} to ` : ""}{fmtDate(at[0].p!.date)}</p>
        </div>
      ) : null}
      {series.length > 1 ? <div className="mt-1 flex flex-wrap gap-4 text-sm text-ink-2">{series.map((s) => <span key={s.name} className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4" style={{ background: s.color }} />{s.name}</span>)}</div> : null}
    </div>
  );
}

/** 0–100 percentile track with a midpoint. */
export function PercentileBar({ pct, dim }: { pct: number | null; dim?: boolean }) {
  return (
    <span className="relative block h-3.5 w-full rounded-sm bg-surface-3" role="img" aria-label={pct === null ? "No percentile" : `${Math.round(pct)}th percentile`}>
      {pct !== null ? <span className={cn("absolute inset-y-0 left-0 rounded-sm", dim && "opacity-50")} style={{ width: `${Math.max(1.5, pct)}%`, background: "var(--mark)" }} /> : null}
      <span className="absolute -inset-y-0.5 left-1/2 w-px bg-ink-2" />
    </span>
  );
}
