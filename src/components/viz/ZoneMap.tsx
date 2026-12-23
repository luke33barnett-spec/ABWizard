"use client";

import { useId, useMemo } from "react";
import { Skeleton } from "@/components/ui";
import { H, sx, sy, W, ZB, ZoneFrame, ZT, ZX, type View } from "@/components/viz/StrikeZone";
import { useQuery } from "@/hooks/useQuery";
import { diffFill, rampFill } from "@/lib/color";
import { fmtDiff, fmtMetric, fmtValue, METRICS, metricCols, readMetric, type MetricId } from "@/lib/stats/registry";

export type ZoneGrid = "3x3" | "5x5" | "attack" | "smooth";
export const ZONE_METRICS: MetricId[] = ["pitches", "swing", "take", "chase", "whiff", "contact", "called_strike", "hard_hit", "avg_ev", "avg_contact", "slg"];
const DOMAIN: Partial<Record<MetricId, [number, number]>> = { chase: [0, 0.6], whiff: [0, 0.6], contact: [0.4, 1], hard_hit: [0, 0.7], avg_ev: [70, 100], avg_contact: [0, 0.65], slg: [0, 1.2], freeze: [0, 0.8] };
const T3 = (ZX * 2) / 3;
const R3 = (ZT - ZB) / 3;
const inCell = (c: number, r: number, off: number) => `plate_loc_side >= ${(-ZX + (c - off) * T3).toFixed(4)} AND plate_loc_side < ${(-ZX + (c - off + 1) * T3).toFixed(4)} AND plate_loc_height > ${(ZT - (r - off + 1) * R3).toFixed(4)} AND plate_loc_height <= ${(ZT - (r - off) * R3).toFixed(4)}`;

interface Region { key: string; label: string; where: string; x: number; y: number; w: number; h: number; tx: number; ty: number; path?: string }
const rect = (l: number, t: number, r: number, b: number) => ({ x: sx(l), y: sy(t), w: sx(r) - sx(l), h: sy(b) - sy(t) });
const V = ["High", "Middle", "Low"];
const Hz = ["3B side", "middle", "1B side"];

function regions(grid: Exclude<ZoneGrid, "smooth">): Region[] {
  if (grid === "attack") {
    const ring = (u: number, inner: number | null) => {
      const o = rect(-ZX * u, 2.5 + u, ZX * u, 2.5 - u);
      const p = (q: typeof o) => `M${q.x} ${q.y}h${q.w}v${q.h}h${-q.w}Z`;
      return p(o) + (inner ? p(rect(-ZX * inner, 2.5 + inner, ZX * inner, 2.5 - inner)) : "");
    };
    const mk = (name: string, u: number, inner: number | null, ty: number): Region => ({ key: name, label: `${name} zone`, where: `attack_zone = '${name}'`, ...rect(-ZX * u, 2.5 + u, ZX * u, 2.5 - u), tx: sx(0), ty, path: ring(u, inner) });
    return [mk("Waste", 2.24, 2, sy(4.6)), mk("Chase", 2, 1.33, sy(2.5 + 1.66)), mk("Shadow", 1.33, 0.67, sy(3.5)), mk("Heart", 0.67, null, sy(2.5))];
  }
  if (grid === "5x5")
    return Array.from({ length: 25 }, (_, i) => {
      const c = i % 5, r = Math.floor(i / 5);
      const b = rect(-ZX + (c - 1) * T3, ZT - (r - 1) * R3, -ZX + c * T3, ZT - r * R3);
      return { key: `${r}-${c}`, label: `Row ${r + 1}, column ${c + 1} of 5`, where: inCell(c, r, 1), ...b, tx: b.x + b.w / 2, ty: b.y + b.h / 2 };
    });
  const out: Region[] = [];
  const X = ZX * 1.95, Tt = 2.5 + 1.85, Bb = 2.5 - 1.85;
  const outer: [number, string, number, number][] = [[11, "High, 3B side off the plate", -1, 1], [12, "High, 1B side off the plate", 1, 1], [13, "Low, 3B side off the plate", -1, -1], [14, "Low, 1B side off the plate", 1, -1]];
  for (const [cell, label, h, v] of outer) {
    const yo = v > 0 ? Tt : Bb, yi = v > 0 ? ZT : ZB;
    const path = `M${sx(0)} ${sy(yo)}H${sx(h * X)}V${sy(2.5)}H${sx(h * ZX)}V${sy(yi)}H${sx(0)}Z`;
    out.push({ key: `z${cell}`, label, where: `zone_cell = ${cell}`, x: 0, y: 0, w: 60, h: 40, tx: sx(h * (X + ZX) / 2), ty: sy((yo + yi) / 2), path });
  }
  for (let i = 0; i < 9; i++) {
    const c = i % 3, r = Math.floor(i / 3);
    const b = rect(-ZX + c * T3, ZT - r * R3, -ZX + (c + 1) * T3, ZT - (r + 1) * R3);
    out.push({ key: `z${i + 1}`, label: `${V[r]}, ${Hz[c]}`, where: `zone_cell = ${i + 1}`, ...b, tx: b.x + b.w / 2, ty: b.y + b.h / 2 });
  }
  return out;
}

const SMOOTH_MIN = 150;
const BIN = 0.2;
const BW = 0.36;

/** One zone picture. `compare` colors by the difference from another set of pitches instead of the raw value. */
export function ZoneMap({ where, compare, metric, grid, view = "catcher", side, minN = 5, onRegion, title }: { where: string; compare?: string | null; metric: MetricId; grid: ZoneGrid; view?: View; side?: string | null; minN?: number; onRegion?: (where: string, label: string) => void; title: string }) {
  const freq = metric === "pitches";
  const regs = useMemo(() => (grid === "smooth" ? [] : regions(grid)), [grid]);
  const keyExpr = grid === "attack" ? "attack_zone" : grid === "3x3" ? "'z' || CAST(zone_cell AS VARCHAR)" : `CASE ${regs.map((r) => `WHEN ${r.where} THEN '${r.key}'`).join(" ")} ELSE 'out' END`;
  const sql = (w: string) => (grid === "smooth"
    ? `SELECT CAST(floor(plate_loc_side / ${BIN}) AS INTEGER) AS bx, CAST(floor(plate_loc_height / ${BIN}) AS INTEGER) AS bz, ${metricCols([metric])} FROM enriched_pitches WHERE (${w}) AND has_loc AND abs(plate_loc_side) < 2.4 AND plate_loc_height BETWEEN -0.2 AND 5 GROUP BY 1, 2`
    : `SELECT ${keyExpr} AS key, ${metricCols([metric])}, count(*) AS n FROM enriched_pitches WHERE (${w}) AND has_loc GROUP BY 1`);
  const a = useQuery(sql(where));
  const b = useQuery(compare && grid !== "smooth" ? sql(compare) : null);
  const clip = useId();

  const cells = useMemo(() => {
    if (!a.data || grid === "smooth") return null;
    const ma = new Map(a.data.map((r) => [String(r.key), r]));
    const mb = new Map((b.data ?? []).map((r) => [String(r.key), r]));
    const tot = a.data.reduce((s, r) => s + Number(r.n), 0);
    const totB = (b.data ?? []).reduce((s, r) => s + Number(r.n), 0);
    const out = regs.map((r) => {
      const va = readMetric(ma.get(r.key), metric), vb = readMetric(mb.get(r.key), metric);
      const x = freq ? (tot ? va.den / tot : null) : va.value;
      const y = freq ? (totB ? vb.den / totB : null) : vb.value;
      return { r, v: va, x, d: compare && x !== null && y !== null ? x - y : null, ref: y, low: freq ? false : va.den < minN };
    });
    const max = Math.max(0.001, ...out.map((o) => o.x ?? 0));
    return { out, tot, dom: freq ? ([0, max] as const) : (DOMAIN[metric] ?? ([0, 1] as const)), outside: Number(ma.get("out")?.n ?? 0) };
  }, [a.data, b.data, regs, metric, grid, compare, freq, minN]);

  const heat = useMemo(() => {
    if (!a.data || grid !== "smooth") return null;
    const pts = a.data.map((r) => ({ x: (Number(r.bx) + 0.5) * BIN, z: (Number(r.bz) + 0.5) * BIN, v: readMetric(r, metric) })).filter((p) => p.v.den);
    const n = pts.reduce((s, p) => s + p.v.den, 0);
    if (n < SMOOTH_MIN) return { n, cells: null, dom: null };
    const step = 0.125;
    const grid2: { x: number; z: number; v: number; w: number }[] = [];
    for (let x = -2.2; x < 2.2; x += step) for (let z = 0; z < 4.9; z += step) {
      let w = 0, s = 0;
      for (const p of pts) {
        const k = Math.exp(-((p.x - x - step / 2) ** 2 + (p.z - z - step / 2) ** 2) / (2 * BW * BW));
        w += k * p.v.den;
        s += k * (freq ? p.v.den : p.v.num);
      }
      grid2.push({ x, z, v: freq ? w : s / w, w });
    }
    const top = Math.max(...grid2.map((g) => g.w));
    const dom = freq ? ([0, top] as const) : (DOMAIN[metric] ?? ([0, 1] as const));
    // Only where at least the weight of ten pitches backs the estimate.
    return { n, dom, cells: grid2.filter((g) => (freq ? g.v > top * 0.04 : g.w >= 10)), step };
  }, [a.data, grid, metric, freq]);

  if (a.error) return <p className="text-sm text-bad">{a.error}</p>;
  if (a.loading || !a.data) return <Skeleton className="mx-auto aspect-[8/9] h-auto max-w-[400px]" />;
  const fmt = (x: number | null) => (freq ? (x === null ? "—" : `${(x * 100).toFixed(1)}%`) : fmtValue(metric, x, 0));
  const dom = (grid === "smooth" ? heat?.dom : cells?.dom) ?? [0, 1];
  const t = (x: number) => Math.max(0.04, Math.min(1, (x - dom[0]) / (dom[1] - dom[0])));
  const small = grid === "5x5";
  return (
    <div className="mx-auto w-full max-w-[420px]">
      <svg data-chart viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full select-none" role="group" aria-label={title}>
        <clipPath id={clip}><rect width={W} height={330} /></clipPath>
        <g transform={view === "pitcher" ? `translate(${W} 0) scale(-1 1)` : undefined} clipPath={`url(#${clip})`}>
          {heat?.cells?.map((c) => <rect key={`${c.x}|${c.z}`} x={sx(c.x)} y={sy(c.z + heat.step!)} width={heat.step! * 66 + 0.6} height={heat.step! * 66 + 0.6} fill={rampFill(t(c.v))} />)}
          {cells?.out.map(({ r, v, x, d, ref, low }) => {
            const fill = x === null ? "var(--surface-2)" : compare ? (freq ? diffFill("swing", (d ?? 0) * 2) : diffFill(metric, d)) : rampFill(t(x));
            const tip = `${r.label}: ${freq ? `${fmt(x)} of pitches (${v.den}/${cells.tot})` : fmtMetric(v)}${compare && d !== null ? ` · teammates ${fmt(ref)} · ${freq ? `${d >= 0 ? "+" : "−"}${Math.abs(d * 100).toFixed(1)} pp` : fmtDiff(metric, d)}` : ""}${low ? " · small sample" : ""}`;
            const p = { fill, stroke: "var(--surface)", strokeWidth: 2, opacity: low && x !== null ? 0.45 : 1 };
            return <g key={r.key} onClick={onRegion ? () => onRegion(r.where, r.label) : undefined} className={onRegion ? "cursor-pointer hover:opacity-85" : undefined}><title>{tip}</title>{r.path ? <path d={r.path} fillRule="evenodd" {...p} /> : <rect x={r.x} y={r.y} width={r.w} height={r.h} {...p} />}</g>;
          })}
        </g>
        <ZoneFrame view={view} grid={grid === "smooth"} side={side} />
        <g className="pointer-events-none">
          {cells?.out.map(({ r, v, x, d, low }) => {
            const tx = view === "pitcher" ? W - r.tx : r.tx;
            return (
              <g key={r.key} textAnchor="middle" fill="var(--ink)" stroke={x === null ? "none" : "var(--surface)"} strokeWidth={2.4} strokeOpacity={0.55} paintOrder="stroke">
                <text x={tx} y={r.ty + (small ? 1 : 2)} fontSize={small ? 12 : 15} fontWeight={600} opacity={low ? 0.8 : 1}>{x === null ? "—" : compare && d !== null ? (freq ? `${d >= 0 ? "+" : "−"}${Math.abs(d * 100).toFixed(0)}` : fmtDiff(metric, d).replace(/ (pp|mph)$/, "")) : fmt(x).replace(" mph", "")}</text>
                <text x={tx} y={r.ty + (small ? 13 : 16)} fontSize={small ? 10 : 11}>{r.key === "Waste" ? "" : `n ${v.den}`}</text>
              </g>
            );
          })}
        </g>
      </svg>
      {grid === "smooth" && !heat?.cells ? <p className="mt-1 text-sm text-ink-2">A smoothed map needs {SMOOTH_MIN} {METRICS[metric].unit}; this has {heat?.n ?? 0}. Use the 3×3 or attack-zone map.</p> : null}
      <Legend metric={metric} compare={Boolean(compare) && grid !== "smooth"} dom={dom} freq={freq} smooth={grid === "smooth"} />
      {cells?.outside ? <p className="text-center text-[13px] text-ink-3">{cells.outside} pitches farther outside the grid are not shown.</p> : null}
    </div>
  );
}

function Legend({ metric, compare, dom, freq, smooth }: { metric: MetricId; compare: boolean; dom: readonly [number, number] | readonly number[]; freq: boolean; smooth: boolean }) {
  if (compare) {
    const dir = METRICS[metric].direction;
    const s = freq ? 0.1 : METRICS[metric].format === "pct" ? 0.2 : METRICS[metric].format === "mph" ? 6 : 0.25;
    const f = (d: number) => (freq ? diffFill("swing", d * 2) : diffFill(metric, d));
    return <p className="flex items-center justify-center gap-2 text-[13px] text-ink-2">{dir === "neutral" || freq ? "Lower" : dir === "higher" ? "Worse than teammates" : "Better than teammates"} <span className="flex h-2.5 w-24 overflow-hidden rounded-sm">{[-s, -s / 2, 0, s / 2, s].map((d) => <span key={d} className="flex-1" style={{ background: f(d) }} />)}</span> {dir === "neutral" || freq ? "Higher" : dir === "higher" ? "Better" : "Worse"}</p>;
  }
  return <p className="num flex items-center justify-center gap-2 text-[13px] text-ink-2">{freq ? "Fewer" : fmtValue(metric, dom[0], 0)} <span className="h-2.5 w-24 rounded-sm" style={{ background: `linear-gradient(90deg, ${rampFill(0.04)}, ${rampFill(1)})` }} /> {freq ? "More" : `${fmtValue(metric, dom[1], 0)}${dom[1] < 1 || smooth ? "+" : ""}`}</p>;
}
