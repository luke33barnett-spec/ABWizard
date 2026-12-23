"use client";

import { fmtDiff, fmtMetric, fmtSample, fmtValue, enough, METRICS, type MetricId, type MetricValue } from "@/lib/stats/registry";
import { toneClass } from "@/lib/color";
import { Pop } from "@/components/ui";
import { cn } from "@/lib/utils";

/** A metric's name that explains itself on click. */
export function Term({ id, full, children, className }: { id: MetricId; full?: boolean; children?: React.ReactNode; className?: string }) {
  const m = METRICS[id];
  return (
    <Pop trigger={<button type="button" className={cn("text-left underline decoration-line-strong decoration-dotted underline-offset-4 hover:decoration-ink-2", className)}>{children ?? (full ? m.name : m.abbr)}</button>}>
      <Definition id={id} />
    </Pop>
  );
}
export function Definition({ id }: { id: MetricId }) {
  const m = METRICS[id];
  return (
    <div className="space-y-2">
      <p className="font-semibold">{m.name}</p>
      <p>{m.definition}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-ink-2">
        <dt className="text-ink-3">Counts</dt><dd>{m.numerator}</dd>
        <dt className="text-ink-3">Out of</dt><dd>{m.denominator}</dd>
        <dt className="text-ink-3">Includes</dt><dd>{m.eligibility}</dd>
        <dt className="text-ink-3">Missing</dt><dd>{m.missing}</dd>
        {m.minSample ? <><dt className="text-ink-3">Sample</dt><dd>Flagged under {m.minSample} {m.unit}</dd></> : null}
      </dl>
    </div>
  );
}

/** Value with its fraction. Small samples are dimmed and say so. */
export function Val({ v, sample = true, className, stack }: { v: MetricValue; sample?: boolean; className?: string; stack?: boolean }) {
  const low = v.value !== null && METRICS[v.id].kind !== "count" && !enough(v);
  return (
    <span className={cn("num", low && "text-ink-2", stack && "inline-flex flex-col items-end leading-tight", className)} title={`${METRICS[v.id].name}: ${fmtMetric(v)}${low ? ` · small sample, flagged under ${METRICS[v.id].minSample} ${METRICS[v.id].unit}` : ""}`}>
      <span className={low ? "italic" : undefined}>{fmtValue(v.id, v.value)}</span>
      {sample && METRICS[v.id].kind !== "count" && v.value !== null ? <span className="text-[12px] text-ink-3">{stack ? "" : " "}{METRICS[v.id].kind === "composite" && v.id !== "iso" ? `${v.id === "ops" ? `(${v.parts![0].den} PA)` : `(${v.parts!.map((p) => p.den).join(" and ")})`}` : fmtSample(v).replace(/ tracked balls in play/, " BIP")}</span> : null}
    </span>
  );
}
export function Diff({ id, diff, label }: { id: MetricId; diff: number | null; label?: string }) {
  if (diff === null) return <span className="text-ink-3">—</span>;
  const c = toneClass(id, diff);
  return <span className={cn("num whitespace-nowrap", c)}>{c === "text-good" ? "▲ " : c === "text-bad" ? "▼ " : ""}{fmtDiff(id, diff)}{label ? <span className="text-ink-3"> {label}</span> : null}</span>;
}
export const gap = (a: MetricValue, b: MetricValue) => (a.value === null || b.value === null ? null : a.value - b.value);
