"use client";

import { diffFill } from "@/lib/color";
import { COUNTS } from "@/lib/baseball";
import { DNA_BARS, percentile } from "@/lib/dna";
import type { RosterRow, Split } from "@/lib/profile";
import { fmtValue, readMetric, type MetricId } from "@/lib/stats/registry";

/** Percentile bars as one SVG, so they print sharply and export as PNG. */
export function MiniDna({ hitter, roster, minPA }: { hitter: string; roster: RosterRow[]; minPA: number }) {
  const row = 18, W = 320, x0 = 122, x1 = 236, h = DNA_BARS.length * row + 14;
  const X = (p: number) => x0 + ((x1 - x0) * p) / 100;
  return (
    <svg data-chart viewBox={`0 0 ${W} ${h}`} className="block w-full" role="img" aria-label="Hitter DNA percentiles">
      {[0, 50, 100].map((p) => <g key={p}><line x1={X(p)} x2={X(p)} y1={12} y2={h} stroke={p === 50 ? "var(--ink-3)" : "var(--line)"} /><text x={X(p)} y={8} fontSize={8.5} textAnchor="middle" fill="var(--ink-3)">{p}</text></g>)}
      {DNA_BARS.map((d, i) => {
        const p = percentile(roster, hitter, d.metric, minPA), y = 14 + i * row;
        return (
          <g key={d.metric}>
            <text x={0} y={y + 11} fontSize={10.5} fill="var(--ink)">{d.label}</text>
            {p.pct === null ? <text x={x0 + 4} y={y + 11} fontSize={9} fill="var(--ink-3)">{p.reason}</text> : <rect x={x0} y={y + 3} width={Math.max(1.5, X(p.pct) - x0)} height={10} rx={2} fill="var(--mark)" />}
            {p.pct === null ? null : <text x={x1 + 26} y={y + 12} fontSize={11.5} fontWeight={700} textAnchor="end" fill="var(--ink)">{Math.round(p.pct)}</text>}
            {p.pct === null ? null : <text x={W} y={y + 12} fontSize={10} textAnchor="end" fill="var(--ink-2)">{fmtValue(d.metric, p.value.value)}</text>}
          </g>
        );
      })}
    </svg>
  );
}

/** Count grid: rate, number of pitches, and color for the gap to teammates. */
export function MiniCounts({ splits, metric, minN }: { splits: Map<string, Split>; metric: MetricId; minN: number }) {
  const cw = 70, ch = 33, L = 38, T = 16;
  return (
    <svg data-chart viewBox={`0 0 ${L + cw * 4} ${T + ch * 3}`} className="block w-full" role="img" aria-label="Rate by count">
      {[0, 1, 2, 3].map((b) => <text key={b} x={L + b * cw + cw / 2} y={11} fontSize={10} textAnchor="middle" fill="var(--ink-2)">{b} balls</text>)}
      {[0, 1, 2].map((s) => <text key={s} x={0} y={T + s * ch + ch / 2 + 4} fontSize={10} fill="var(--ink-2)">{s} str</text>)}
      {COUNTS.map((c) => {
        const [b, s] = c.split("-").map(Number), sp = splits.get(c);
        const v = readMetric(sp?.me, metric), t = readMetric(sp?.mates, metric), low = v.den < minN;
        const x = L + b * cw, y = T + s * ch;
        return (
          <g key={c}>
            <rect x={x + 1} y={y + 1} width={cw - 2} height={ch - 2} rx={3} fill={low || t.value === null ? "transparent" : diffFill(metric, v.value! - t.value)} stroke="var(--line-strong)" strokeWidth={0.75} strokeDasharray={low ? "3 3" : undefined} />
            <text x={x + cw / 2} y={y + 15} fontSize={13} fontWeight={650} textAnchor="middle" fill={low ? "var(--ink-3)" : "var(--ink)"}>{v.value === null ? "—" : `${Math.round(v.value * 100)}%`}</text>
            <text x={x + cw / 2} y={y + 27} fontSize={9.5} textAnchor="middle" fill="var(--ink-2)">{v.num}/{v.den}</text>
          </g>
        );
      })}
    </svg>
  );
}
