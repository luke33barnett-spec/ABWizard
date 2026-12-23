"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { Plus, X } from "lucide-react";
import { useData } from "@/components/providers/DataProvider";
import { useInspector } from "@/components/providers/InspectorProvider";
import { PeriodSelect } from "@/components/shell/FilterBar";
import { PlayerPicker } from "@/components/shell/PlayerPicker";
import { btn, Button, Check, Empty, ErrorNote, PageHead, Pop, Section, Segmented, Select, Skeleton } from "@/components/ui";
import { Diff, gap, Term, Val } from "@/components/ui/metric";
import { LineChart } from "@/components/viz/Charts";
import { CountMatrix, COUNT_METRICS } from "@/components/viz/Counts";
import { ZoneMap, ZONE_METRICS, type ZoneGrid } from "@/components/viz/ZoneMap";
import { useQuery, useRoster } from "@/hooks/useQuery";
import { displayName, hitterHref, PITCH_TYPE_NAME, PITCH_TYPES } from "@/lib/baseball";
import { DNA_BARS, percentile, similarHitters } from "@/lib/dna";
import type { Row } from "@/lib/ingest";
import { globalToFilter, periodLabel, type PeriodChoice } from "@/lib/periods";
import type { RosterRow } from "@/lib/profile";
import { Binder, sqlStr, whereSql, type PitchFilter } from "@/lib/stats/filters";
import { fmtValue, METRICS, metricCols, readMetric, type MetricId } from "@/lib/stats/registry";
import { perPaSql, rolling } from "@/lib/stats/rolling";
import { TREND_METRICS } from "@/lib/trends";
import { cn } from "@/lib/utils";

const COLORS = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)"];
interface Col { key: string; hitter: string; label: string; sub: string; where: string; filter: PitchFilter; roster: RosterRow[] | null; color: string }

const SUMMARY: { group: string; ids: MetricId[] }[] = [
  { group: "Results", ids: ["avg", "obp", "slg", "ops", "k", "bb"] },
  { group: "Swing decisions", ids: ["swing", "chase", "heart_swing", "freeze", "first_pitch_swing", "decision_diff"] },
  { group: "Contact", ids: ["whiff", "zone_contact", "chase_contact", "hard_hit", "avg_ev"] },
  { group: "Two strikes", ids: ["two_strike_contact", "two_strike_whiff", "two_strike_chase", "two_strike_freeze", "k_looking"] },
];
/** One query for all columns: each part tagged with its column number. */
const union = (cols: Col[], dims: Record<string, string>, metrics: readonly MetricId[], extra = "TRUE") =>
  cols.map((c, i) => `SELECT ${i} AS ci, ${Object.entries(dims).map(([k, e]) => `${e} AS ${k}`).join(", ")}, ${metricCols(metrics)} FROM enriched_pitches WHERE ${c.where} AND (${extra}) GROUP BY ALL`).join("\nUNION ALL\n");
const cell = (rows: Row[] | null, ci: number, k: string, v: string) => rows?.find((r) => Number(r.ci) === ci && r[k] === v) ?? null;

export function ComparePage() {
  const { filters, ctx, filter, hitters, periodText } = useData();
  const params = useSearchParams();
  const names = [...new Set(params.getAll("h"))].filter((n) => hitters.some((h) => h.name === n)).slice(0, 4);
  const periods = params.get("mode") === "periods";
  const [pa, setPa] = useState<PeriodChoice | null>(null);
  const [pb, setPb] = useState<PeriodChoice | null>(null);
  const [s1, s2] = ctx.seasons.slice(-2);
  const a: PeriodChoice = pa ?? (s2 ? { kind: "season", id: s1.id } : { kind: "all" });
  const b: PeriodChoice = pb ?? (s2 ? { kind: "season", id: s2.id } : { kind: "lastPA", n: 50 });
  const fa = periods ? globalToFilter({ ...filters, period: a }, ctx) : filter;
  const fb = periods ? globalToFilter({ ...filters, period: b }, ctx) : filter;
  const ra = useRoster(fa), rb = useRoster(fb);
  const go = (h: string[], p = periods) => window.history.pushState(null, "", `/compare?${[...h.map((n) => `h=${encodeURIComponent(n)}`), ...(p ? ["mode=periods"] : [])].join("&")}`);
  const mk = (hitter: string, i: number, f: PitchFilter, roster: RosterRow[] | null, label: string, sub: string): Col => ({ key: `${hitter}${i}`, hitter, label, sub, filter: f, where: `${whereSql(f)} AND batter_name = ${sqlStr(hitter)}`, roster, color: COLORS[i] });
  const pl = (p: PeriodChoice) => periodLabel(p, ctx.seasons, ctx.customPeriods).replace("Each hitter's last", "Last");
  const cols: Col[] = periods ? (names[0] ? [mk(names[0], 0, fa, ra.roster, pl(a), displayName(names[0])), mk(names[0], 1, fb, rb.roster, pl(b), displayName(names[0]))] : []) : names.map((n, i) => mk(n, i, fa, ra.roster, displayName(n), periodText));
  const enough = periods ? names.length === 1 : names.length >= 2;
  const sim = useMemo(() => (names.length === 1 && !periods && ra.roster ? similarHitters(ra.roster, names[0], filters.minPA) : null), [names, periods, ra.roster, filters.minPA]);
  const err = ra.error ?? rb.error;
  return (
    <div className="space-y-5">
      <PageHead title="Compare" sub={periods ? "One hitter in two periods" : "Two to four hitters under the same filters"} actions={<Segmented label="Mode" value={periods ? "periods" : "hitters"} onChange={(v) => go(v === "periods" ? names.slice(0, 1) : names, v === "periods")} options={[{ value: "hitters", label: "Hitters" }, { value: "periods", label: "Two periods" }]} />} />
      <div className="flex flex-wrap items-center gap-2">
        {names.slice(0, periods ? 1 : 4).map((n, i) => <span key={n} className="inline-flex h-9 items-center gap-2 rounded-md border border-line-strong bg-surface pl-3 pr-1">{periods ? null : <span className="size-2.5 rounded-full" style={{ background: COLORS[i] }} />}<Link href={hitterHref(n)} className="font-medium hover:underline">{displayName(n)}</Link><Button size="sm" variant="ghost" className="h-7 px-1.5" aria-label={`Remove ${displayName(n)}`} onClick={() => go(names.filter((x) => x !== n))}><X /></Button></span>)}
        {names.length < (periods ? 1 : 4) ? <Pop trigger={<Button><Plus aria-hidden /> Add hitter</Button>}><PlayerPicker key={names.join()} autoFocus exclude={names} onPick={(n) => go([...names, n])} /></Pop> : null}
        {periods ? <span className="flex flex-wrap items-center gap-2 text-sm text-ink-2"><span className="size-2.5 rounded-full" style={{ background: COLORS[0] }} />First period <PeriodSelect value={a} onChange={setPa} label="First period" /><span className="size-2.5 rounded-full" style={{ background: COLORS[1] }} />Second period <PeriodSelect value={b} onChange={setPb} label="Second period" /><span className="text-ink-3">These replace the dates in the filter bar.</span></span> : null}
      </div>
      {!enough ? (
        <>
          <Empty title={periods ? "Choose a hitter" : names.length ? "Add at least one more hitter" : "Choose two to four hitters"}>Use Add hitter, or select hitters in the roster table on the Team page.</Empty>
          {sim ? <Section title={`Similar approach to ${displayName(names[0])}`} sub={`Standardized distance across ${sim.group} hitters with ${filters.minPA}+ PA. It describes the data so far and predicts nothing.`}>
            {sim.reason ? <p className="text-ink-2">{sim.reason}</p> : <ul className="divide-y divide-line">{sim.list.slice(0, 6).map((s) => <li key={s.hitter} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5"><span className="w-44 font-medium">{displayName(s.hitter)}</span><span className="num w-28 text-sm text-ink-2">{s.distance.toFixed(2)} SD apart</span><span className="min-w-0 flex-1 text-sm text-ink-2">Alike: {s.alike.map((m) => METRICS[m].abbr).join(", ")}. Different: {s.different.map((m) => METRICS[m].abbr).join(", ")}.</span><Button size="sm" onClick={() => go([names[0], s.hitter])}>Compare</Button></li>)}</ul>}
          </Section> : null}
        </>
      ) : err ? <ErrorNote error={err} /> : !ra.roster || !rb.roster ? <Skeleton className="h-[600px]" /> : <Body cols={cols} minN={filters.minN} minPA={filters.minPA} />}
      {enough ? <Link href="/" className={btn("ghost", "sm")}>Back to team</Link> : null}
    </div>
  );
}

/** Two to four hitters under the global filters, without page controls (used in presentation mode). */
export function CompareHitters({ names }: { names: string[] }) {
  const { filters, filter, periodText } = useData();
  const { roster, error } = useRoster();
  const w = whereSql(filter);
  const cols = useMemo<Col[]>(() => names.map((n, i) => ({ key: `${n}${i}`, hitter: n, label: displayName(n), sub: periodText, filter, where: `${w} AND batter_name = ${sqlStr(n)}`, roster, color: COLORS[i] })), [names, periodText, filter, w, roster]);
  return error ? <ErrorNote error={error} /> : roster ? <Body cols={cols} minN={filters.minN} minPA={filters.minPA} /> : <Skeleton className="h-[600px]" />;
}

const Head = ({ cols, first, extra }: { cols: Col[]; first: string; extra?: ReactNode }) => <thead><tr><th scope="col">{first}</th>{cols.map((c) => <th key={c.key} scope="col"><span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: c.color }} />{c.label}</span></th>)}{extra}</tr></thead>;
const PM: MetricId[] = ["pitches", "swing", "chase", "whiff", "hard_hit", "avg_contact"];
const FAM = ["Fastball", "Breaking", "Offspeed"];

function Body({ cols, minN, minPA }: { cols: Col[]; minN: number; minPA: number }) {
  const { openSet } = useInspector();
  const [cm, setCm] = useState<MetricId>("swing");
  const [zm, setZm] = useState<MetricId>("whiff");
  const [grid, setGrid] = useState<ZoneGrid>("3x3");
  const [pm, setPm] = useState<MetricId>("whiff");
  const [sm, setSm] = useState<MetricId>("whiff");
  const [tm, setTm] = useState<MetricId>("chase");
  const [win, setWin] = useState<"25" | "50" | "100">("50");
  const [samples, setSamples] = useState(true);
  const two = cols.length === 2;
  // One hitter in two periods reads as a change over time: later minus earlier.
  const change = two && cols[0].hitter === cols[1].hitter;
  const counts = useQuery(union(cols, { c: "count_str" }, COUNT_METRICS));
  const types = useQuery(union(cols, { t: "pitch_type" }, PM));
  const seqs = useQuery(union(cols, { p: "prev_pitch_group", g: "pitch_group" }, ["whiff", "chase"], "prev_pitch_group IS NOT NULL"));
  const b = new Binder(true);
  const per = useQuery(cols.map((c, i) => `SELECT ${i} AS ci, * FROM (${perPaSql({ ...c.filter, batters: [c.hitter] }, TREND_METRICS, b)})`).join("\nUNION ALL\n"));
  const lines = useMemo(() => per.data && cols.map((c, i) => ({ name: c.label, color: c.color, points: rolling(per.data!.filter((r) => Number(r.ci) === i), tm, Number(win)).map((p) => ({ x: p.at, value: p.value, date: p.date, from: p.from })) })), [per.data, cols, tm, win]);
  const me = (c: Col) => c.roster!.find((r) => r.batter_name === c.hitter);
  const see = (c: Col, m: MetricId, cond: string, t: string) => openSet({ title: `${displayName(c.hitter)}: ${t}`, sub: c.sub, where: `${c.where} AND ${cond} AND (${METRICS[m].den})`, highlight: METRICS[m].num, metric: m });
  const row = (label: ReactNode, key: string, m: MetricId, get: (i: number) => Row | null | undefined, cond?: string, title?: string) => {
    const vs = cols.map((_, i) => readMetric(get(i), m));
    return <tr key={key}><td>{label}</td>{vs.map((v, i) => <td key={cols[i].key}>{cond && v.value !== null ? <button type="button" className="hover:underline" onClick={() => see(cols[i], m, cond, title ?? key)}><Val v={v} sample={samples} /></button> : <Val v={v} sample={samples} />}</td>)}{two ? <td><Diff id={m} diff={change ? gap(vs[1], vs[0]) : gap(vs[0], vs[1])} /></td> : null}</tr>;
  };
  const gapHead = change ? <th scope="col">Change, first to second</th> : two ? <th scope="col">{cols[0].label.split(" ").at(-1)} minus {cols[1].label.split(" ").at(-1)}</th> : null;
  const opt = (ids: readonly MetricId[]) => ids.map((m) => ({ value: m, label: m === "pitches" ? "Pitch frequency" : METRICS[m].name }));
  const missing = cols.filter((c) => !me(c));
  if (missing.length) return <Empty title={`No pitches for ${missing.map((c) => c.label).join(" and ")} with these filters`}>Widen the dates or reset the filters.</Empty>;
  return (
    <div className="space-y-5">
      <Section flush title="Side by side" actions={<Check checked={samples} onChange={setSamples}>Show fractions</Check>}>
        <div className="overflow-x-auto border-t border-line"><table className="tbl pin"><Head cols={cols} first="Statistic" extra={gapHead} />
          <tbody><tr><td>Plate appearances</td>{cols.map((c) => <td key={c.key}>{me(c)!.overall_pa}</td>)}{two ? <td /> : null}</tr>
            {SUMMARY.flatMap((g) => [<tr key={g.group}><td colSpan={cols.length + 1 + Number(two)} className="pt-4! text-sm font-semibold">{g.group}</td></tr>, ...g.ids.map((m) => row(<Term id={m} full />, m, m, (i) => me(cols[i])))])}</tbody></table></div>
      </Section>
      <Section title="Percentiles" sub={`Among hitters in the imported data with ${minPA}+ PA${cols[0].roster === cols[1].roster ? "" : ", each period against its own group"}`}>
        <ul className="grid gap-x-10 gap-y-4 lg:grid-cols-3">{DNA_BARS.map((d) => <li key={d.metric}><p className="text-sm font-medium"><Term id={d.metric}>{d.label}</Term></p>{cols.map((c) => { const p = percentile(c.roster!, c.hitter, d.metric, minPA); return <div key={c.key} className="num mt-1 flex items-center gap-2 text-[13px]" title={`${c.label}: ${fmtValue(d.metric, p.value.value)}`}><span className="relative h-3 flex-1 rounded-sm bg-surface-3">{p.pct !== null ? <span className="absolute inset-y-0 left-0 rounded-sm" style={{ width: `${Math.max(1.5, p.pct)}%`, background: c.color }} /> : null}<span className="absolute -inset-y-0.5 left-1/2 w-px bg-ink-2" /></span><span className="w-32 truncate text-right">{p.pct === null ? <span className="text-ink-3">{p.reason}</span> : <><strong>{Math.round(p.pct)}</strong> <span className="text-ink-3">{fmtValue(d.metric, p.value.value)}</span></>}</span></div>; })}</li>)}</ul>
        <Key cols={cols} />
      </Section>
      <Section title="Counts" sub="Pitches thrown in each count" actions={<Select label="Statistic" value={cm} onChange={setCm} options={opt(COUNT_METRICS)} />}>
        {counts.data ? <div className={cn("grid gap-x-8 gap-y-6", two ? "xl:grid-cols-2" : "lg:grid-cols-2")}>{cols.map((c, i) => <figure key={c.key}><figcaption className="pb-2 font-medium">{c.label}</figcaption><CountMatrix compact splits={new Map(counts.data!.filter((r) => Number(r.ci) === i && r.c).map((r) => [String(r.c), { me: r, mates: null }]))} metric={cm} mode="raw" minN={minN} onPick={(x) => see(c, cm, `count_str = '${x}'`, `${x} counts`)} /></figure>)}</div> : <Skeleton className="h-72" />}
      </Section>
      <Section title="Zone" sub="Catcher’s view" actions={<><Select label="Statistic" value={zm} onChange={setZm} options={opt(ZONE_METRICS)} /><Segmented label="Map" value={grid} onChange={setGrid} options={[{ value: "3x3", label: "3×3" }, { value: "5x5", label: "5×5" }, { value: "attack", label: "Attack zones" }, { value: "smooth", label: "Smoothed" }]} /></>}>
        <div className="flex flex-wrap justify-center gap-6">{cols.map((c) => { const s = me(c)!.side; return <figure key={c.key} className="min-w-0 flex-1 basis-[260px]"><figcaption className="text-center font-medium">{c.label}</figcaption><ZoneMap title={`${c.label} ${METRICS[zm].name}`} where={c.where} metric={zm} grid={grid} minN={minN} side={s === "S" ? null : s} onRegion={(w, l) => see(c, zm, w, l)} /></figure>; })}</div>
      </Section>
      <div className="grid gap-5 xl:grid-cols-2">
        <Section title="By pitch type" actions={<Select label="Statistic" value={pm} onChange={setPm} options={opt(PM.slice(1))} />}>{types.data ? <div className="overflow-x-auto"><table className="tbl"><Head cols={cols} first="Pitch" extra={gapHead} /><tbody>{PITCH_TYPES.filter((t) => cols.some((_, i) => cell(types.data, i, "t", t))).map((t) => row(PITCH_TYPE_NAME[t], PITCH_TYPE_NAME[t], pm, (i) => cell(types.data, i, "t", t), `pitch_type = '${t}'`))}</tbody></table></div> : <Skeleton />}</Section>
        <Section title="After the previous pitch" sub="Where a setup gets to him" actions={<Select label="Statistic" value={sm} onChange={setSm} options={opt(["whiff", "chase"])} />}>{seqs.data ? <div className="overflow-x-auto"><table className="tbl"><Head cols={cols} first="Sequence" extra={gapHead} /><tbody>{FAM.flatMap((p) => FAM.map((g) => row(`${p} → ${g}`, `${p} → ${g}`, sm, (i) => seqs.data!.find((r) => Number(r.ci) === i && r.p === p && r.g === g), `prev_pitch_group = '${p}' AND pitch_group = '${g}'`)))}</tbody></table></div> : <Skeleton />}</Section>
      </div>
      <Section title="Rolling trend" sub="By each hitter’s own plate appearance number, so the lines line up by experience and not by date" actions={<><Select label="Statistic" value={tm} onChange={setTm} options={opt(TREND_METRICS)} /><Segmented label="Window" value={win} onChange={setWin} options={[{ value: "25", label: "25 PA" }, { value: "50", label: "50 PA" }, { value: "100", label: "100 PA" }]} /></>}>{lines ? <LineChart id={tm} series={lines} xLabel="Plate appearance" title={`Rolling ${METRICS[tm].name}`} /> : <Skeleton className="h-72" />}</Section>
    </div>
  );
}
const Key = ({ cols }: { cols: Col[] }) => <p className="flex flex-wrap gap-4 pt-4 text-sm text-ink-2">{cols.map((c) => <span key={c.key} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: c.color }} />{c.label}</span>)}</p>;
