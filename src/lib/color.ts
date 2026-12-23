/** Fills built from theme tokens, so charts follow dark, light and print themes. */
import { evaluate, METRICS, type MetricId } from "@/lib/stats/registry";

export const GROUP_COLOR: Record<string, string> = { Fastball: "var(--fb)", Breaking: "var(--brk)", Offspeed: "var(--off)", Other: "var(--neutral)" };

const mix = (pole: string, t: number) => `color-mix(in oklab, var(${pole}) ${Math.round(Math.max(0, Math.min(1, t)) * 85)}%, var(--div-mid))`;

/** Full color at this difference, per unit. */
const SPAN: Record<string, number> = { pct: 0.2, pp: 0.25, avg: 0.25, mph: 6, deg: 12, int: 1 };

/** Better/worse colors for metrics with a direction; blue (lower) and amber (higher) for descriptive ones. */
export function diffFill(id: MetricId, diff: number | null | undefined): string {
  if (diff === null || diff === undefined || !Number.isFinite(diff)) return "transparent";
  const t = Math.min(1, Math.abs(diff) / SPAN[METRICS[id].format]) ** 0.85;
  const e = evaluate(id, diff);
  return mix(e > 0 ? "--div-good" : e < 0 ? "--div-bad" : diff > 0 ? "--div-hi" : "--div-lo", t);
}
/** One-hue ramp for magnitude; `t` is 0..1. */
export const rampFill = (t: number | null) => (t === null ? "transparent" : mix("--div-lo", t));
export const toneClass = (id: MetricId, diff: number | null | undefined) => (evaluate(id, diff) > 0 ? "text-good" : evaluate(id, diff) < 0 ? "text-bad" : "text-ink-2");
