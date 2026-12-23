"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { useData } from "@/components/providers/DataProvider";
import { useInspector } from "@/components/providers/InspectorProvider";
import { btn, Button, Check, Empty, ErrorNote, inputCls, PageHead, Section, Select, Skeleton, Tag } from "@/components/ui";
import { Diff, gap, Term, Val } from "@/components/ui/metric";
import { ApproachMap, MAP_METRICS } from "@/components/viz/ApproachMap";
import { PngButton } from "@/components/viz/png";
import { RosterTable } from "@/components/team/RosterTable";
import { useRoster } from "@/hooks/useQuery";
import { displayName, hitterHref } from "@/lib/baseball";
import { changeComparison, teamInsights, type Insight } from "@/lib/insights";
import type { RosterRow } from "@/lib/profile";
import { mergeFilters, whereSql } from "@/lib/stats/filters";
import { fmtSample, fmtValue, METRICS, METRIC_IDS, readMetric, sumRows, type MetricId } from "@/lib/stats/registry";

const HEAD: MetricId[] = ["ops", "k", "bb", "chase", "whiff", "heart_swing", "hard_hit"];
const MORE: MetricId[] = ["swing", "first_pitch_swing", "zone_swing", "freeze", "zone_contact", "two_strike_contact", "two_strike_chase", "avg_ev", "sweet_spot", "weak_contact", "iso", "decision_diff"];

export function useTeam() {
  const d = useData();
  const cur = useRoster();
  const cmp = useMemo(() => changeComparison(d.filters, d.ctx, d.filter, d.periodText), [d.filters, d.ctx, d.filter, d.periodText]);
  const a = useRoster(cmp && !cmp.sameAsScreen ? cmp.cur : null);
  const b = useRoster(cmp ? cmp.prev : null);
  const curRows = cmp?.sameAsScreen ? cur.roster : a.roster;
  const insights = useMemo(() => (cur.roster && (!cmp || (curRows && b.roster)) ? teamInsights(cur.roster, curRows, b.roster, cmp, d.filters.minPA) : null), [cur.roster, curRows, b.roster, cmp, d.filters.minPA]);
  return { ...cur, cmp, prev: cmp?.sameAsScreen ? b.roster : null, insights };
}

export function TeamSummary({ roster, prev, prevLabel }: { roster: RosterRow[]; prev: RosterRow[] | null; prevLabel?: string }) {
  const [more, setMore] = useState(false);
  const t = useMemo(() => sumRows(roster, METRIC_IDS), [roster]);
  const p = useMemo(() => (prev?.length ? sumRows(prev, METRIC_IDS) : null), [prev]);
  const cell = (id: MetricId, big: boolean) => {
    const v = readMetric(t, id);
    return (
      <div key={id} className="min-w-0">
        <dt className="text-sm text-ink-2"><Term id={id} /></dt>
        <dd className={big ? "num text-[28px] font-semibold leading-9 tracking-tight" : "num text-lg font-semibold"}>{fmtValue(id, v.value)}</dd>
        <dd className="num truncate text-[13px] text-ink-3">{id === "ops" ? `${v.parts![0].den} PA counted` : fmtSample(v).replace("tracked balls in play", "BIP")}</dd>
        {p ? <dd className="text-[13px]"><Diff id={id} diff={gap(v, readMetric(p, id))} label={`vs ${prevLabel}`} /></dd> : null}
      </div>
    );
  };
  const s = (id: MetricId) => fmtValue(id, readMetric(t, id).value);
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-5 2xl:grid-cols-[auto_auto_repeat(7,minmax(0,1fr))]">
        <div><dt className="text-sm text-ink-2"><Term id="pa" full /></dt><dd className="num text-[28px] font-semibold leading-9 tracking-tight">{s("pa")}</dd><dd className="num text-[13px] text-ink-3">{s("pitches")} pitches</dd></div>
        <div className="max-sm:order-first max-sm:col-span-2"><dt className="text-sm text-ink-2"><Term id="avg" /> / <Term id="obp" /> / <Term id="slg" /></dt><dd className="num whitespace-nowrap text-[28px] font-semibold leading-9 tracking-tight">{s("avg")}<span className="text-ink-3"> / </span>{s("obp")}<span className="text-ink-3"> / </span>{s("slg")}</dd><dd className="num text-[13px] text-ink-3">{readMetric(t, "avg").den} at-bats</dd></div>
        {HEAD.map((m) => cell(m, true))}
      </dl>
      {more ? <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-line pt-4 sm:grid-cols-4 xl:grid-cols-6">{MORE.map((m) => cell(m, false))}</dl> : null}
      <Button size="sm" variant="ghost" className="-ml-2.5" onClick={() => setMore((x) => !x)} aria-expanded={more}>{more ? "Fewer statistics" : "More statistics"}</Button>
    </div>
  );
}

export function InsightList({ insights, cmp }: { insights: Insight[]; cmp: ReturnType<typeof changeComparison> }) {
  const { openSet } = useInspector();
  const { filter } = useData();
  if (!insights.length) return <p className="text-ink-2">Nothing stands out beyond chance with these filters. Insights appear when a change or a habit is supported by enough pitches.</p>;
  const open = (i: Insight) => {
    const m = METRICS[i.metric];
    const f = mergeFilters(i.scope === "current" && cmp ? cmp.cur : filter, i.hitter ? { batters: [i.hitter] } : {});
    openSet({ title: `${i.hitter ? displayName(i.hitter) : "Team"}: ${m.name}`, sub: i.scope === "current" ? cmp?.curLabel : undefined, where: `${whereSql(f)} AND (${m.den})`, highlight: m.num, metric: i.metric });
  };
  return (
    <ul className="grid gap-x-8 gap-y-4 lg:grid-cols-3">
      {insights.map((i) => (
        <li key={i.kind} className="flex flex-col items-start gap-1.5">
          <Tag tone={i.kind === "improvement" ? "good" : i.kind === "concern" ? "bad" : "neutral"}>{i.title}</Tag>
          <p className="text-base">{i.headline}</p>
          <div className="mt-auto flex gap-3 text-sm"><button type="button" onClick={() => open(i)} className="text-accent hover:underline">See the pitches</button>{i.hitter ? <Link href={hitterHref(i.hitter)} className="text-accent hover:underline">Open profile</Link> : null}</div>
        </li>
      ))}
    </ul>
  );
}

export function MapPanel({ roster, selected, setSelected, height, defaultLabels = true }: { roster: RosterRow[]; selected: string[]; setSelected: (f: (s: string[]) => string[]) => void; height?: number; defaultLabels?: boolean }) {
  const { filters, setFilters } = useData();
  const router = useRouter();
  const [x, setX] = useState<MetricId>("chase");
  const [y, setY] = useState<MetricId>("heart_swing");
  const [labels, setLabels] = useState(defaultLabels);
  const [picking, setPicking] = useState(false);
  const [table, setTable] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => roster.filter((r) => r.overall_pa >= filters.minPA), [roster, filters.minPA]);
  const opts = MAP_METRICS.map((m) => ({ value: m, label: METRICS[m].name }));
  const pick = (n: string) => (picking ? setSelected((s) => toggle(s, n)) : router.push(hitterHref(n)));
  return (
    <div className="space-y-3">
      <div className="no-print flex flex-wrap items-center gap-x-4 gap-y-2">
        <Select label="Across" showLabel value={x} onChange={setX} options={opts} />
        <Select label="Up" showLabel value={y} onChange={setY} options={opts} />
        <label className="flex items-center gap-2 text-sm text-ink-2">Min PA <input type="number" min={0} max={1000} value={filters.minPA} onChange={(e) => setFilters({ minPA: Math.max(0, Math.min(1000, Number(e.target.value) || 0)) })} className={`${inputCls} num w-20`} /></label>
        <Check checked={labels} onChange={setLabels}>Names</Check>
        <Check checked={picking} onChange={setPicking}>Select to compare</Check>
        <Check checked={table} onChange={setTable}>Show as table</Check>
        <span className="ml-auto flex items-center gap-2">{selected.length ? <CompareLink selected={selected} clear={() => setSelected(() => [])} /> : null}<PngButton target={box} title={`${METRICS[y].name} vs ${METRICS[x].name}`} /></span>
      </div>
      {!rows.length ? <Empty title={`No hitter has ${filters.minPA} plate appearances with these filters`}>Lower the minimum or widen the dates.</Empty> : table ? (
        <div className="overflow-x-auto"><table className="tbl"><thead><tr><th scope="col">Hitter</th><th>PA</th><th>{METRICS[x].name}</th><th>{METRICS[y].name}</th><th>Hard-Hit Rate</th></tr></thead><tbody>{rows.map((r) => <tr key={r.batter_name}><td><Link className="hover:underline" href={hitterHref(r.batter_name)}>{displayName(r.batter_name)}</Link></td><td>{r.overall_pa}</td>{[x, y, "hard_hit" as const].map((m, i) => <td key={i}><Val v={readMetric(r, m)} /></td>)}</tr>)}</tbody></table></div>
      ) : <div ref={box}><ApproachMap rows={rows} x={x} y={y} selected={selected} onPick={pick} labels={labels} height={height} picking={picking} /></div>}
    </div>
  );
}
export const toggle = (s: string[], n: string) => (s.includes(n) ? s.filter((q) => q !== n) : [...s, n].slice(-4));
export function CompareLink({ selected, clear }: { selected: string[]; clear: () => void }) {
  return <>{selected.length > 1 ? <Link className={btn("primary", "sm")} href={`/compare?h=${selected.map(encodeURIComponent).join("&h=")}`}>Compare {selected.length} hitters <ArrowRight aria-hidden /></Link> : <span className="text-sm text-ink-2">Select one more to compare</span>}<Button size="sm" variant="ghost" onClick={clear}>Clear</Button></>;
}

export function TeamPage() {
  const { teamLabel, periodText, filters } = useData();
  const { roster, error, retry, prev, cmp, insights } = useTeam();
  const [selected, setSelected] = useState<string[]>([]);
  return (
    <div className="space-y-5">
      <PageHead title={filters.team === "ALL" ? "All hitters" : `${teamLabel} hitters`} sub={`${periodText}. Imported tracking data, not official statistics.`} />
      {error ? <ErrorNote error={error} retry={retry} /> : !roster ? <><Skeleton className="h-40" /><Skeleton className="h-32" /><Skeleton className="h-[480px]" /></> : !roster.length ? <Empty title="No pitches match these filters">Reset the filters or choose a wider period.</Empty> : (
        <>
          <Section><TeamSummary roster={roster} prev={prev} prevLabel={cmp?.prevLabel} /></Section>
          <Section title="What stands out" sub={cmp ? `Change compares ${cmp.curLabel} with ${cmp.prevLabel}.` : undefined}>{insights ? <InsightList insights={insights} cmp={cmp} /> : <Skeleton className="h-24" />}</Section>
          <Section title="Approach map" sub="Who attacks hittable pitches, and who expands the zone. Select a circle to open the hitter."><MapPanel roster={roster} selected={selected} setSelected={setSelected} /></Section>
          <Section flush title="Roster" actions={selected.length ? <CompareLink selected={selected} clear={() => setSelected([])} /> : null}><RosterTable roster={roster} selected={selected} onSelect={(n) => setSelected((s) => toggle(s, n))} /></Section>
        </>
      )}
    </div>
  );
}
