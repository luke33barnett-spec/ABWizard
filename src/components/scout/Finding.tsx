"use client";

import { useState } from "react";
import { useData } from "@/components/providers/DataProvider";
import { useInspector } from "@/components/providers/InspectorProvider";
import { useScan } from "@/components/providers/ScanProvider";
import { Button, ErrorNote, Tag } from "@/components/ui";
import { displayName } from "@/lib/baseball";
import { FINDING_GROUPS, rateLabel, type Counted, type Evidence, type Finding } from "@/lib/scanner";
import { sqlStr } from "@/lib/stats/filters";
import { METRICS } from "@/lib/stats/registry";

export const pc = (c: Counted) => (c.den ? `${((c.num / c.den) * 100).toFixed(1)}%` : "—");
export const pp = (d: number) => `${d >= 0 ? "+" : "−"}${Math.abs(d * 100).toFixed(1)} pp`;
const TONE: Record<Evidence, "solid" | "neutral" | "warn"> = { Strong: "solid", Moderate: "neutral", Exploratory: "warn" };
const EV_TITLE: Record<Evidence, string> = {
  Strong: "Stands out after correcting for every check in the scan, with 25 or more chances",
  Moderate: "Some support after correction, with 15 or more chances",
  Exploratory: "Unusual, but could easily be chance. Worth a look at video, not a conclusion",
};

/** Hitter and comparison on the same 0–100% track, with the range chance alone could produce. */
export function RateTrack({ f }: { f: Finding }) {
  const v = f.value.num / f.value.den, c = f.comparison.num / f.comparison.den;
  return (
    <span className="relative block h-5 w-full" role="img" aria-label={`${pc(f.value)} against ${pc(f.comparison)}`} title={`95% range ${Math.round(f.interval.lo * 100)}% to ${Math.round(f.interval.hi * 100)}%`}>
      <span className="absolute inset-x-0 top-2 h-1 rounded bg-surface-3" />
      <span className="absolute top-2 h-1 rounded bg-ink-3" style={{ left: `${f.interval.lo * 100}%`, width: `${(f.interval.hi - f.interval.lo) * 100}%` }} />
      <span className="absolute top-0.5 h-4 w-0.5 -translate-x-1/2 bg-ink" style={{ left: `${c * 100}%` }} />
      <span className="absolute top-1 size-3 -translate-x-1/2 rounded-full ring-2 ring-surface" style={{ left: `${v * 100}%`, background: "var(--mark)" }} />
    </span>
  );
}

export function FindingRow({ f, showHitter, plain }: { f: Finding; showHitter?: boolean; plain?: boolean }) {
  const { where } = useData();
  const { openSet } = useInspector();
  const [more, setMore] = useState(false);
  const m = METRICS[f.metric];
  const open = () => openSet({
    title: `${displayName(f.hitter)}: ${f.headline}`, sub: `${f.value.den} ${m.unit} across ${f.pas} plate appearances`,
    where: `${where} AND batter_name = ${sqlStr(f.hitter)} AND ${f.cellSql}`, highlight: m.num, metric: f.metric,
  });
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <p className="min-w-0 flex-1 text-base">{showHitter ? <span className="font-semibold">{displayName(f.hitter)}. </span> : null}{f.headline}</p>
        <span className="flex shrink-0 items-center gap-1.5">{f.tone === "strength" ? <Tag tone="good">▲ Strength</Tag> : f.tone === "concern" ? <Tag tone="bad">▼ Concern</Tag> : null}<Tag tone={TONE[f.evidence]} title={EV_TITLE[f.evidence]}>{f.evidence}</Tag></span>
      </div>
      <div className="num mt-1 grid items-center gap-x-5 gap-y-1 text-sm text-ink-2 sm:grid-cols-[minmax(0,1fr)_200px]">
        <p>{rateLabel(f)}<strong className="font-semibold text-ink">{pc(f.value)}</strong> ({f.value.num}/{f.value.den}) against {pc(f.comparison)} ({f.comparison.num}/{f.comparison.den}) for {f.comparison.label}. <strong className="whitespace-nowrap font-semibold text-ink">{pp(f.delta)}</strong></p>
        <RateTrack f={f} />
      </div>
      {f.warning ? <p className="text-sm text-warn">{f.warning}</p> : null}
      {plain ? null : (
        <div className="mt-1 flex flex-wrap gap-x-4 text-sm"><button type="button" onClick={open} className="text-accent hover:underline">Matching pitches and PAs</button><button type="button" onClick={() => setMore((x) => !x)} aria-expanded={more} className="text-ink-2 hover:text-ink hover:underline">{more ? "Less" : "Review and evidence"}</button></div>
      )}
      {more ? (
        <dl className="num mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-l-2 border-line-strong pl-3 text-sm">
          <dt className="text-ink-3">Suggested review</dt><dd>{f.review}</dd>
          <dt className="text-ink-3">Statistic</dt><dd>{m.name}: {m.definition}</dd>
          {f.secondary ? <><dt className="text-ink-3">Also</dt><dd>{pc(f.secondary)} ({f.secondary.num}/{f.secondary.den}) for {f.secondary.label}</dd></> : null}
          <dt className="text-ink-3">95% range</dt><dd>{(f.interval.lo * 100).toFixed(0)}% to {(f.interval.hi * 100).toFixed(0)}%</dd>
          <dt className="text-ink-3">How often</dt><dd>{f.per100.toFixed(0)} chances per 100 of his plate appearances</dd>
          <dt className="text-ink-3">Evidence</dt><dd>{EV_TITLE[f.evidence]}. Adjusted p = {f.q < 0.001 ? "under 0.001" : f.q.toFixed(3)}</dd>
        </dl>
      ) : null}
    </li>
  );
}

export function ScanStatus() {
  const { result, progress, running, error, start, cancel } = useScan();
  if (error) return <ErrorNote error={error} retry={start} />;
  if (running && progress)
    return (
      <div role="status" className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm"><span className="num">{progress.label}: {progress.done} of {progress.total} steps{progress.findings.length ? `, ${progress.findings.length} findings so far` : ""}</span><Button size="sm" onClick={cancel}>Cancel scan</Button></div>
        <div className="h-1.5 rounded bg-surface-3"><div className="h-full rounded bg-crimson-hi transition-[width]" style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div>
      </div>
    );
  if (!result) return <div className="flex flex-wrap items-center gap-3"><Button variant="primary" onClick={start}>Run scan</Button><span className="text-sm text-ink-2">Runs on this computer. You can keep working while it does.</span></div>;
  return (
    <div className="num flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-2">
      <span>{result.checks} checks, {result.cells.toLocaleString()} comparisons, {result.hitters} hitters in {(result.ms / 1000).toFixed(1)} s. Saved for these filters.</span>
      <Button size="sm" variant="ghost" onClick={start}>Run again</Button>
      {result.failed.length ? <span className="text-warn">{result.failed.length} checks could not run and were skipped.</span> : null}
    </div>
  );
}

/** Findings grouped by topic with evidence filters. */
export function FindingList({ findings, showHitter, perGroup = 5 }: { findings: Finding[]; showHitter?: boolean; perGroup?: number }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const groups = FINDING_GROUPS.map((g) => ({ ...g, list: findings.filter((f) => f.group === g.id) })).filter((g) => g.list.length);
  if (!groups.length) return <p className="py-6 text-ink-2">Nothing matches. Tendencies appear only when they stand out from the comparison by more than chance would explain.</p>;
  return (
    <div className="grid gap-x-10 gap-y-8 xl:grid-cols-2">
      {groups.map((g) => (
        <section key={g.id} id={`g-${g.id}`} className="min-w-0">
          <h3 className="flex items-baseline justify-between gap-3 border-b border-line-strong pb-1.5 text-lg font-semibold">{g.label}<span className="num text-sm font-normal text-ink-3">{g.list.length}</span></h3>
          <p className="pt-1 text-sm text-ink-3">{g.blurb}</p>
          <ul className="divide-y divide-line">{g.list.slice(0, open[g.id] ? 200 : perGroup).map((f) => <FindingRow key={f.id} f={f} showHitter={showHitter} />)}</ul>
          {g.list.length > perGroup ? <button type="button" className="text-sm text-accent hover:underline" onClick={() => setOpen((o) => ({ ...o, [g.id]: !o[g.id] }))}>{open[g.id] ? "Show fewer" : `Show all ${g.list.length}`}</button> : null}
        </section>
      ))}
    </div>
  );
}
