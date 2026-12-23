"use client";

import { useMemo, useState } from "react";
import { pitchTypeRows, SplitTable, useMine, zoneRows, type PanelProps } from "@/components/hitter/common";
import { useData } from "@/components/providers/DataProvider";
import { ResultTag, useInspector } from "@/components/providers/InspectorProvider";
import { Button, Drawer, ErrorNote, Section, Segmented, Select, Skeleton } from "@/components/ui";
import { Diff, gap, Term, Val } from "@/components/ui/metric";
import { ShareBar } from "@/components/viz/Charts";
import { CountFlow, CountMatrix, CountMix, COUNT_METRICS, flowSql, reachedSql, type CountMode } from "@/components/viz/Counts";
import { ZoneMap } from "@/components/viz/ZoneMap";
import { useQuery, useSplits } from "@/hooks/useQuery";
import { displayName } from "@/lib/baseball";
import { GROUP_COLOR } from "@/lib/color";
import type { Row } from "@/lib/ingest";
import { sqlStr } from "@/lib/stats/filters";
import { METRICS, readMetric, type MetricId } from "@/lib/stats/registry";

type Pick = MetricId | "mix" | "next";
export function Counts({ hitter }: PanelProps) {
  const { filters, where } = useData();
  const [pick, setPick] = useState<Pick>("swing");
  const [mode, setMode] = useState<CountMode>("raw");
  const [open, setOpen] = useState<string | null>(null);
  const mine = useMine(hitter);
  const metric: MetricId = pick === "mix" || pick === "next" ? "swing" : pick;
  const s = useSplits(hitter, { c: "count_str" }, COUNT_METRICS);
  const col = pick === "next" ? "next_pitch_group" : "pitch_group";
  const mix = useQuery(pick === "mix" || pick === "next" ? `SELECT count_str AS count, ${col} AS family, count(*) AS n FROM enriched_pitches WHERE ${mine} AND count_str IS NOT NULL AND ${col} IS NOT NULL GROUP BY 1, 2` : null);
  const reached = useQuery(reachedSql(where, `batter_name = ${sqlStr(hitter)}`));
  const flow = useQuery(flowSql(mine));
  const opts = [...COUNT_METRICS.map((m) => ({ value: m as Pick, label: METRICS[m].name, group: "Pitches in the count" })), { value: "mix" as Pick, label: "Pitch mix received", group: "Pitch mix" }, { value: "next" as Pick, label: "Next pitch received", group: "Pitch mix" }];
  return (
    <div className="space-y-5">
      <Section title="Count matrix" sub="Measured on the pitches thrown in each count. Select a count for everything about it."
        actions={<><Select label="Show" value={pick} onChange={setPick} options={opts} />{pick !== "mix" && pick !== "next" ? <Segmented label="Values" value={mode} onChange={setMode} options={[{ value: "raw", label: "Actual" }, { value: "diff", label: "vs teammates" }]} /> : null}</>}>
        <div className="max-w-[1100px]">
          {s.error ? <ErrorNote error={s.error} retry={s.retry} /> : pick === "mix" || pick === "next" ? (mix.data ? <CountMix rows={mix.data as { count: string; family: string; n: number }[]} minN={filters.minN} onPick={setOpen} /> : <Skeleton className="h-80" />) : s.splits ? <CountMatrix splits={s.splits} metric={metric} mode={mode} minN={filters.minN} onPick={setOpen} active={open} /> : <Skeleton className="h-80" />}
        </div>
        <p className="pt-3 text-[13px] text-ink-3">{pick === "next" ? "The pitch that followed, in the same plate appearance." : pick === "mix" ? "Share of fastballs, breaking balls and offspeed he saw in the count." : <><Term id={metric} full />. {mode === "diff" ? METRICS[metric].direction === "neutral" ? "Amber: higher than teammates. Blue: lower." : "Green: better for the hitter than teammates. Red: worse." : "Stronger blue: higher."} Dashed cells have under {filters.minN} chances.</>}</p>
      </Section>
      <Section title="Count flow" sub="Where his plate appearances go, and how they end after reaching a count">{reached.data && flow.data ? <CountFlow reached={reached.data} flow={flow.data} onPick={setOpen} /> : reached.error ? <ErrorNote error={reached.error} /> : <Skeleton className="h-80" />}</Section>
      <Drawer wide open={open !== null} onClose={() => setOpen(null)} title={`${displayName(hitter)} in ${open} counts`} sub="Pitches thrown in this count, and what happened after reaching it">{open ? <CountDetail count={open} hitter={hitter} reached={reached.data ?? []} flow={flow.data ?? []} /> : null}</Drawer>
    </div>
  );
}

const TM: MetricId[] = ["pitches", "swing", "freeze", "chase", "whiff", "hard_hit"];
const HEAD: MetricId[] = ["swing", "zone_swing", "chase", "whiff", "hard_hit"];
function CountDetail({ count, hitter, reached, flow }: { count: string; hitter: string; reached: Row[]; flow: Row[] }) {
  const mine = useMine(hitter);
  const { openSet } = useInspector();
  const cond = `count_str = '${count}'`;
  const types = useSplits(hitter, { t: "pitch_type" }, TM, cond);
  const zones = useSplits(hitter, { z: "attack_zone" }, ["pitches", "swing", "take", "whiff"], cond);
  const all = useSplits(hitter, { a: "'x'" }, HEAD, cond);
  const res = useQuery(`SELECT pa_result AS r, count(DISTINCT pa_uid) AS n FROM enriched_pitches WHERE ${mine} AND ${cond} AND pa_is_complete GROUP BY 1 ORDER BY 2 DESC`);
  const fam = useQuery(`SELECT pitch_group AS g, count(*) AS n FROM enriched_pitches WHERE ${mine} AND ${cond} AND pitch_group IS NOT NULL GROUP BY 1`);
  const a = all.splits?.get("x");
  const me = reached.find((r) => r.c === count && r.me), tm = reached.find((r) => r.c === count && !r.me);
  const pc = (r: Row | undefined, k: string) => (r && Number(r.reached) ? `${((Number(r[k]) / Number(r.reached)) * 100).toFixed(1)}%` : "—");
  const next = flow.filter((f) => f.src === count).map((f) => ({ d: String(f.dst), n: Number(f.n) })).sort((x, y) => y.n - x.n);
  const tot = next.reduce((s, x) => s + x.n, 0);
  const h = (t: string, sub: string) => <div><h3 className="text-base font-semibold">{t}</h3><p className="text-sm text-ink-3">{sub}</p></div>;
  const swap = useMemo(() => new Map(["Fastball", "Breaking", "Offspeed"].map((g) => [g, Number(fam.data?.find((f) => f.g === g)?.n ?? 0)])), [fam.data]);
  return (
    <div className="space-y-7 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><dl className="flex flex-wrap gap-x-8 gap-y-3">{a ? HEAD.map((m) => { const v = readMetric(a.me, m); return <div key={m}><dt className="text-sm text-ink-2"><Term id={m} /></dt><dd className="text-xl font-semibold"><Val v={v} /></dd><dd className="text-[13px]"><Diff id={m} diff={gap(v, readMetric(a.mates, m))} label="vs teammates" /></dd></div>; }) : null}</dl>
        <Button onClick={() => openSet({ title: `${displayName(hitter)}: ${count} counts`, where: `${mine} AND ${cond}` })}>All pitches and plate appearances</Button></div>
      <div className="grid gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
        <div className="space-y-2">{h("Where he is pitched", "Share of pitches, catcher’s view")}<ZoneMap title={`Pitch locations in ${count}`} where={`${mine} AND ${cond}`} metric="pitches" grid="3x3" onRegion={(w, l) => openSet({ title: `${displayName(hitter)}: ${count}, ${l.toLowerCase()}`, where: `${mine} AND ${cond} AND ${w}` })} /></div>
        <div className="min-w-0 space-y-5">
          <div className="space-y-2">{h("Pitches in this count", "What he sees and what he does with it")}<ShareBar items={[...swap].map(([g, n]) => ({ label: g, n, color: GROUP_COLOR[g] }))} />{types.splits ? <SplitTable hitter={hitter} splits={types.splits} rows={pitchTypeRows.map((r) => ({ ...r, cond: `${r.cond} AND ${cond}`, title: `${r.title}, ${count}` }))} metrics={TM} head="Pitch" sortBy="pitches" /> : <Skeleton className="h-40" />}</div>
          <div className="space-y-2">{h("Swing decisions by zone", "In this count only")}{zones.splits ? <SplitTable hitter={hitter} splits={zones.splits} rows={zoneRows.map((r) => ({ ...r, cond: `${r.cond} AND ${cond}`, title: `${r.title}, ${count}` }))} metrics={["pitches", "swing", "take", "whiff"]} head="Zone" /> : null}</div>
        </div>
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <div className="space-y-2">{h("After reaching this count", "Each plate appearance counted once")}
          <table className="tbl"><thead><tr><th scope="col">Outcome</th><th>Hitter ({Number(me?.reached ?? 0)} PA)</th><th>Teammates ({Number(tm?.reached ?? 0)} PA)</th></tr></thead><tbody>{[["k", "Strikeout"], ["bb", "Walk"], ["ob", "On base"]].map(([k, l]) => <tr key={k}><td>{l}</td><td>{pc(me, k)}</td><td>{pc(tm, k)}</td></tr>)}</tbody></table>
          <ul className="flex flex-wrap gap-2">{res.data?.map((r) => <li key={String(r.r)} className="num inline-flex items-center gap-1 text-sm"><ResultTag result={String(r.r)} /> {Number(r.n)}</li>)}</ul></div>
        <div className="space-y-2">{h("What happened next", "Every pitch thrown in this count")}
          <table className="tbl"><thead><tr><th scope="col">Next</th><th>Pitches</th><th>Share</th></tr></thead><tbody>{next.map((n) => <tr key={n.d}><td>{n.d === "end" ? "Plate appearance ended" : n.d === count ? "Stayed (foul with two strikes)" : `Went to ${n.d}`}</td><td>{n.n}</td><td>{((n.n / tot) * 100).toFixed(1)}%</td></tr>)}</tbody></table></div>
      </div>
    </div>
  );
}
