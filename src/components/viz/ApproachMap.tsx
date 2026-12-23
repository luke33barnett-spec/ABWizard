"use client";

import { useMemo, useState } from "react";
import { displayName, lastName } from "@/lib/baseball";
import { rampFill } from "@/lib/color";
import { useWidth } from "@/hooks/useWidth";
import { ticks, tickLabel } from "@/components/viz/Charts";
import { fmtMetric, fmtValue, METRICS, readMetric, sumRows, type MetricId } from "@/lib/stats/registry";
import type { RosterRow } from "@/lib/profile";

export const MAP_METRICS: MetricId[] = ["chase", "whiff", "zone_contact", "k", "bb", "heart_swing", "first_pitch_swing", "two_strike_contact", "hard_hit", "avg_ev", "ops", "iso"];

/** Quadrant names describe what is seen. Only the default pair gets words; other pairs say which side is which. */
export function quadrants(x: MetricId, y: MetricId): { tl: string; tr: string; bl: string; br: string } {
  if (x === "chase" && y === "heart_swing") return { tl: "Attacks strikes, leaves balls", tr: "Swings at both", bl: "Takes both", br: "Expands, takes hittable strikes" };
  const a = METRICS[x].abbr, b = METRICS[y].abbr;
  return { tl: `Lower ${a}, higher ${b}`, tr: `Higher ${a}, higher ${b}`, bl: `Lower ${a}, lower ${b}`, br: `Higher ${a}, lower ${b}` };
}

export function ApproachMap({ rows, x, y, selected, onPick, height = 460, labels = true, picking }: { rows: RosterRow[]; x: MetricId; y: MetricId; selected: string[]; onPick: (name: string) => void; height?: number; labels?: boolean; picking?: boolean }) {
  const { ref, width } = useWidth<HTMLDivElement>(900);
  const [hover, setHover] = useState<string | null>(null);
  const m = useMemo(() => {
    const pts = rows.map((r) => ({ r, name: r.batter_name, vx: readMetric(r, x), vy: readMetric(r, y), hh: readMetric(r, "hard_hit"), pa: Number(r.overall_pa) })).filter((p) => p.vx.value !== null && p.vy.value !== null);
    if (!pts.length) return null;
    const team = sumRows(rows, [x, y]);
    const tx = readMetric(team, x), ty = readMetric(team, y);
    const ext = (vals: number[]) => { const lo = Math.min(...vals), hi = Math.max(...vals), p = (hi - lo || 0.1) * 0.13; return [lo - p, hi + p] as const; };
    const [xl, xh] = ext([...pts.map((p) => p.vx.value!), tx.value!]);
    const [yl, yh] = ext([...pts.map((p) => p.vy.value!), ty.value!]);
    const L = 58, R = 16, T = 26, B = 46;
    const X = (v: number) => L + ((v - xl) / (xh - xl)) * (width - L - R);
    const Y = (v: number) => T + (1 - (v - yl) / (yh - yl)) * (height - T - B);
    const maxPa = Math.max(...pts.map((p) => p.pa));
    const hhs = pts.map((p) => p.hh.value).filter((v): v is number => v !== null);
    const hl = Math.min(...hhs, 1), hh = Math.max(...hhs, 0);
    const dots = pts.map((p) => ({ ...p, cx: X(p.vx.value!), cy: Y(p.vy.value!), rad: 6 + 13 * Math.sqrt(p.pa / maxPa), t: p.hh.value === null ? null : hh > hl ? 0.15 + 0.85 * ((p.hh.value - hl) / (hh - hl)) : 0.5 })).sort((a, b) => b.rad - a.rad);
    // Names go right, left, above or below their dot, wherever nothing is in the way.
    const taken = dots.map((d) => ({ x0: d.cx - d.rad, x1: d.cx + d.rad, y0: d.cy - d.rad, y1: d.cy + d.rad, name: d.name }));
    const names = [...dots].sort((a, b) => Number(selected.includes(b.name)) - Number(selected.includes(a.name)) || b.pa - a.pa).flatMap((d) => {
      const w = lastName(d.name).length * 7.4 + 4;
      const spots = [{ x: d.cx + d.rad + 5, y: d.cy + 4, a: "start" }, { x: d.cx - d.rad - 5, y: d.cy + 4, a: "end" }, { x: d.cx, y: d.cy - d.rad - 6, a: "middle" }, { x: d.cx, y: d.cy + d.rad + 15, a: "middle" }] as const;
      for (const s of spots) {
        const x0 = s.a === "start" ? s.x : s.a === "end" ? s.x - w : s.x - w / 2;
        const box = { x0, x1: x0 + w, y0: s.y - 12, y1: s.y + 3, name: d.name };
        if (box.x0 < L || box.x1 > width - 2 || box.y0 < T || box.y1 > height - B) continue;
        if (taken.some((t) => t.name !== d.name && t.x0 < box.x1 && t.x1 > box.x0 && t.y0 < box.y1 && t.y1 > box.y0)) continue;
        taken.push({ ...box, name: `label:${d.name}` });
        return [{ ...s, name: d.name }];
      }
      return [];
    });
    return { dots, names, tx, ty, X, Y, xl, xh, yl, yh, L, R, T, B, hl, hh, maxPa };
  }, [rows, x, y, width, height, selected]);
  if (!m) return <div ref={ref}><p className="py-10 text-ink-2">No hitter has both statistics with these filters.</p></div>;
  const q = quadrants(x, y);
  const h = hover ? m.dots.find((d) => d.name === hover) : null;
  const pref = x === "chase" && y === "heart_swing";
  const qt = (tx: number, ty: number, a: "start" | "end", text: string, strong?: boolean) => <text x={tx} y={ty} textAnchor={a} fontSize={13} fontWeight={strong ? 600 : 400} fill={strong ? "var(--ink-2)" : "var(--ink-3)"}>{text}</text>;
  const narrow = width < 560;
  return (
    <div ref={ref} className="relative">
      <svg data-chart viewBox={`0 0 ${width} ${height}`} width="100%" height={height} className="block select-none" role="group" aria-label={`${METRICS[y].name} against ${METRICS[x].name} for ${m.dots.length} hitters`}>
        {ticks(m.yl, m.yh, 5).map((t) => <g key={`y${t}`}><line x1={m.L} x2={width - m.R} y1={m.Y(t)} y2={m.Y(t)} stroke="var(--line)" /><text x={m.L - 8} y={m.Y(t) + 4} textAnchor="end" fontSize={12.5} fill="var(--ink-3)">{tickLabel(y, t)}</text></g>)}
        {ticks(m.xl, m.xh, narrow ? 4 : 7).map((t) => <g key={`x${t}`}><line x1={m.X(t)} x2={m.X(t)} y1={m.T} y2={height - m.B} stroke="var(--line)" /><text x={m.X(t)} y={height - m.B + 18} textAnchor="middle" fontSize={12.5} fill="var(--ink-3)">{tickLabel(x, t)}</text></g>)}
        {m.tx.value !== null ? <line x1={m.X(m.tx.value)} x2={m.X(m.tx.value)} y1={m.T} y2={height - m.B} stroke="var(--ink-2)" strokeWidth={1.5} strokeDasharray="6 4" /> : null}
        {m.ty.value !== null ? <line x1={m.L} x2={width - m.R} y1={m.Y(m.ty.value)} y2={m.Y(m.ty.value)} stroke="var(--ink-2)" strokeWidth={1.5} strokeDasharray="6 4" /> : null}
        {!narrow ? <>{qt(m.L + 4, m.T - 10, "start", q.tl, pref)}{qt(width - m.R, m.T - 10, "end", q.tr)}{qt(m.L + 8, height - m.B - 9, "start", q.bl)}{qt(width - m.R - 4, height - m.B - 9, "end", q.br)}</> : null}
        <text x={(m.L + width - m.R) / 2} y={height - 6} textAnchor="middle" fontSize={13} fontWeight={500} fill="var(--ink-2)">{METRICS[x].name} (team {fmtValue(x, m.tx.value)})</text>
        <text transform={`translate(14 ${(m.T + height - m.B) / 2}) rotate(-90)`} textAnchor="middle" fontSize={13} fontWeight={500} fill="var(--ink-2)">{METRICS[y].name} (team {fmtValue(y, m.ty.value)})</text>
        {m.dots.map((d) => {
          const sel = selected.includes(d.name);
          return (
            <g key={d.name} role="button" tabIndex={0} aria-pressed={picking ? sel : undefined} aria-label={`${displayName(d.name)}: ${METRICS[x].abbr} ${fmtValue(x, d.vx.value)}, ${METRICS[y].abbr} ${fmtValue(y, d.vy.value)}, ${d.pa} PA`}
              onMouseEnter={() => setHover(d.name)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(d.name)} onBlur={() => setHover(null)} onClick={() => onPick(d.name)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(d.name); } }}
              opacity={selected.length && !sel && hover !== d.name ? 0.55 : 1} className="cursor-pointer outline-none">
              <circle cx={d.cx} cy={d.cy} r={d.rad} fill={d.t === null ? "var(--surface-2)" : rampFill(d.t)} stroke={sel || hover === d.name ? "var(--ink)" : "var(--ink-3)"} strokeWidth={sel || hover === d.name ? 2.5 : 1} />
            </g>
          );
        })}
        {labels ? <g className="pointer-events-none">{m.names.map((n) => <text key={n.name} x={n.x} y={n.y} textAnchor={n.a} fontSize={13} fontWeight={selected.includes(n.name) ? 700 : 500} fill="var(--ink)" stroke="var(--surface)" strokeWidth={3} strokeLinejoin="round" paintOrder="stroke">{lastName(n.name)}</text>)}</g> : null}
      </svg>
      {h ? (
        <div className="num pointer-events-none absolute z-10 w-60 rounded-md border border-line-strong bg-surface-2 px-3 py-2 text-[13px] shadow-lg" style={{ left: Math.max(0, Math.min(width - 244, h.cx + (h.cx > width / 2 ? -h.rad - 252 : h.rad + 12))), top: Math.max(0, Math.min(height - 110, h.cy - 45)) }}>
          <p className="font-semibold">{displayName(h.name)}</p>
          {[h.vx, h.vy, ...(x === "hard_hit" || y === "hard_hit" ? [] : [h.hh])].map((v) => <p key={v.id}><span className="text-ink-2">{METRICS[v.id].abbr}</span> {v.id === "ops" ? fmtValue("ops", v.value) : fmtMetric(v)}</p>)}
          <p className="text-ink-2">{h.pa} plate appearances</p>
        </div>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-1 text-[13px] text-ink-2">
        <span className="inline-flex items-center gap-2">Hard-hit {fmtValue("hard_hit", m.hl, 0)} <span className="h-2.5 w-24 rounded-sm" style={{ background: `linear-gradient(90deg, ${rampFill(0.15)}, ${rampFill(1)})` }} /> {fmtValue("hard_hit", m.hh, 0)}</span>
        <span>Larger circle: more plate appearances (up to {m.maxPa})</span>
        <span>Dashed lines: team rate</span>
      </div>
    </div>
  );
}
