/** Small, dependency-free statistics used across the app. Documented in docs/METHODOLOGY.md. */

const Z95 = 1.959964;

/** Wilson score interval for a proportion (well behaved at small n and near 0/1). */
export function wilson(num: number, den: number, z = Z95): { lo: number; hi: number } | null {
  if (den <= 0) return null;
  const p = num / den;
  const z2 = z * z;
  const c = (p + z2 / (2 * den)) / (1 + z2 / den);
  const h = (z / (1 + z2 / den)) * Math.sqrt((p * (1 - p)) / den + z2 / (4 * den * den));
  return { lo: Math.max(0, c - h), hi: Math.min(1, c + h) };
}

/** Newcombe interval for the difference of two proportions (built from two Wilson intervals). */
export function diffInterval(n1: number, d1: number, n2: number, d2: number): { lo: number; hi: number } | null {
  const a = wilson(n1, d1);
  const b = wilson(n2, d2);
  if (!a || !b) return null;
  const p1 = n1 / d1;
  const p2 = n2 / d2;
  return {
    lo: p1 - p2 - Math.sqrt((p1 - a.lo) ** 2 + (b.hi - p2) ** 2),
    hi: p1 - p2 + Math.sqrt((a.hi - p1) ** 2 + (p2 - b.lo) ** 2),
  };
}

function normalCdf(x: number): number {
  // Abramowitz & Stegun 7.1.26, |error| < 1.5e-7
  const t = 1 / (1 + 0.3275911 * (Math.abs(x) / Math.SQRT2));
  const e = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp((-x * x) / 2);
  return x >= 0 ? (1 + e) / 2 : (1 - e) / 2;
}

/** Two-sided p-value for the difference of two independent proportions (pooled z). */
export function twoPropP(n1: number, d1: number, n2: number, d2: number): number {
  if (d1 <= 0 || d2 <= 0) return 1;
  const p = (n1 + n2) / (d1 + d2);
  const se = Math.sqrt(p * (1 - p) * (1 / d1 + 1 / d2));
  if (se === 0) return 1;
  return 2 * (1 - normalCdf(Math.abs(n1 / d1 - n2 / d2) / se));
}

/** Benjamini–Hochberg adjusted p-values (false-discovery-rate control across many checks). */
export function bhAdjust(ps: number[]): number[] {
  const order = ps.map((p, i) => [p, i] as const).sort((a, b) => b[0] - a[0]);
  const out = new Array<number>(ps.length);
  let min = 1;
  order.forEach(([p, i], k) => {
    min = Math.min(min, (p * ps.length) / (ps.length - k));
    out[i] = min;
  });
  return out;
}

/**
 * Percentile (0–100) of values[i] within `values`, itself included:
 * (number below + half of the ties) / (n − 1). Best = 100, worst = 0, equal
 * values always get equal percentiles. Null for groups under two.
 */
export function percentileRank(values: number[], v: number, higherIsBetter = true): number | null {
  if (values.length < 2) return null;
  let below = 0;
  let equal = 0;
  for (const x of values) {
    if (Math.abs(x - v) < 1e-12) equal++;
    else if (higherIsBetter ? x < v : x > v) below++;
  }
  return Math.max(0, Math.min(100, ((below + Math.max(0, equal - 1) / 2) / (values.length - 1)) * 100));
}
