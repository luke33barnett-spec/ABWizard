"use client";

import { useRef, useState, type ReactNode } from "react";
import { useMine, type PanelProps } from "@/components/hitter/common";
import { useData } from "@/components/providers/DataProvider";
import { useInspector } from "@/components/providers/InspectorProvider";
import { Button, inputCls, Section, Segmented, Select, Skeleton } from "@/components/ui";
import { Term } from "@/components/ui/metric";
import { PngButton } from "@/components/viz/png";
import { PitchLegend, POINT_COLS, StrikeZonePlot, type PitchPoint, type View } from "@/components/viz/StrikeZone";
import { ZoneMap, ZONE_METRICS, type ZoneGrid } from "@/components/viz/ZoneMap";
import { useQuery } from "@/hooks/useQuery";
import { COUNTS, displayName, PITCH_TYPE_NAME, PITCH_TYPES, type Count, type PitchGroup, type PitchType } from "@/lib/baseball";
import { sqlStr, whereSql, type PitchFilter } from "@/lib/stats/filters";
import { METRICS, type MetricId } from "@/lib/stats/registry";

type Grid = ZoneGrid | "points";
type Second = "none" | "mates" | "diff" | "hand" | "strikes";
interface Local { count: string; pitch: string; hand: "ALL" | "R" | "L"; side: "ALL" | "R" | "L"; result: string; lo: string; hi: string }
const NONE: Local = { count: "ALL", pitch: "ALL", hand: "ALL", side: "ALL", result: "ALL", lo: "", hi: "" };

function toFilter(l: Local): PitchFilter {
  const f: PitchFilter = {};
  if (l.count === "2K") f.twoStrikes = true;
  else if (l.count === "<2K") f.twoStrikes = false;
  else if (l.count.startsWith("B:")) f.buckets = [l.count.slice(2) as never];
  else if (l.count !== "ALL") f.counts = [l.count as Count];
  if (l.pitch.startsWith("G:")) f.pitchGroups = [l.pitch.slice(2) as PitchGroup];
  else if (l.pitch !== "ALL") f.pitchTypes = [l.pitch as PitchType];
  if (l.hand !== "ALL") f.pitcherHand = l.hand;
  if (l.side !== "ALL") f.batterSide = l.side;
  const v = (s: string) => (s && Number.isFinite(Number(s)) ? Number(s) : undefined);
  f.veloMin = v(l.lo);
  f.veloMax = v(l.hi);
  if (l.result === "swing") f.swing = true;
  else if (l.result === "take") f.swing = false;
  else if (l.result !== "ALL") f.calls = [l.result as never];
  return f;
}

export function Zone({ hitter, roster }: PanelProps) {
  const { filter, filters, where } = useData();
  const { openSet, openPa } = useInspector();
  const [metric, setMetric] = useState<MetricId>("swing");
  const [grid, setGrid] = useState<Grid>("3x3");
  const [view, setView] = useState<View>("catcher");
  const [second, setSecond] = useState<Second>("mates");
  const [l, setL] = useState<Local>(NONE);
  const box = useRef<HTMLDivElement>(null);
  const bats = roster.find((r) => r.batter_name === hitter)?.side;
  const set = (p: Partial<Local>) => setL((o) => ({ ...o, ...p }));
  // Panel choices narrow the filter bar; they never widen it.
  const local = whereSql(toFilter(l));
  const mine = `${useMine(hitter)} AND ${local}`;
  // Inside and outside only mean something for one batting side, so teammates are matched to it.
  const side = l.side !== "ALL" ? l.side : bats === "R" || bats === "L" ? bats : null;
  const mates = `${where} AND batter_name <> ${sqlStr(hitter)} AND ${local}${side ? ` AND batter_side = '${side}'` : ""}`;
  const name = displayName(hitter);
  const first = second === "hand" ? `${mine} AND pitcher_throws = 'R'` : second === "strikes" ? `${mine} AND NOT two_strikes` : mine;
  const other = second === "hand" ? `${mine} AND pitcher_throws = 'L'` : second === "strikes" ? `${mine} AND two_strikes` : mates;
  const matesLabel = side ? `Teammates batting ${side === "R" ? "right" : "left"}` : "Teammates";
  const map = (w: string, label: string, compare?: string, who?: "mates") => (
    <figure className="min-w-0 flex-1 basis-[300px]">
      <figcaption className="pb-1 text-center text-sm font-medium">{label}</figcaption>
      {grid === "points" ? <Points where={w} view={view} side={side} onPick={openPa} /> : <ZoneMap title={`${label}: ${METRICS[metric].name}`} where={w} compare={compare} metric={metric} grid={grid} view={view} side={side} minN={filters.minN} onRegion={(c, r) => openSet({ title: `${who ? "Teammates" : name}: ${r}`, where: `${w} AND ${c} AND (${METRICS[metric].den})`, highlight: METRICS[metric].kind === "rate" ? METRICS[metric].num : undefined, metric })} />}
    </figure>
  );
  const dirty = JSON.stringify(l) !== JSON.stringify(NONE);
  const lab = (t: string, c: ReactNode) => <label className="flex items-center gap-2 text-sm text-ink-2">{t}{c}</label>;
  return (
    <Section title="Zone" sub={<>Batting side is taken from each pitch. Pitches without a tracked location are left out.</>} actions={<PngButton target={box} title={`${name} ${METRICS[metric].name} by zone`} />}>
      <div className="flex flex-wrap items-center gap-2">
        {grid !== "points" ? <Select label="Statistic" value={metric} onChange={setMetric} options={ZONE_METRICS.map((m) => ({ value: m, label: m === "pitches" ? "Pitch frequency" : METRICS[m].name }))} /> : null}
        <Segmented label="Map" value={grid} onChange={setGrid} options={[{ value: "3x3", label: "3×3" }, { value: "5x5", label: "5×5" }, { value: "attack", label: "Attack zones" }, { value: "smooth", label: "Smoothed" }, { value: "points", label: "Pitches" }]} />
        <Select label="Next to" showLabel value={second} onChange={setSecond} options={[{ value: "none", label: "One map" }, { value: "mates", label: "Teammates" }, ...(grid === "points" || grid === "smooth" ? [] : [{ value: "diff" as const, label: "Gap to teammates" }]), { value: "hand", label: "RHP and LHP" }, { value: "strikes", label: "Under 2 and 2 strikes" }]} />
        <Segmented label="Perspective" value={view} onChange={setView} options={[{ value: "catcher", label: "Catcher’s view" }, { value: "pitcher", label: "Pitcher’s view" }]} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 border-b border-line pb-4">
        <Select label="Count" value={l.count} onChange={(count) => set({ count })} options={[{ value: "ALL", label: "All counts" }, { value: "2K", label: "Two strikes" }, { value: "<2K", label: "Under two strikes" }, { value: "B:Hitter Ahead", label: "Hitter ahead" }, { value: "B:Pitcher Ahead", label: "Hitter behind" }, ...COUNTS.map((c) => ({ value: c as string, label: c, group: "Counts" }))]} />
        {filters.pitch === "ALL" ? <Select label="Pitch" value={l.pitch} onChange={(pitch) => set({ pitch })} options={[{ value: "ALL", label: "All pitches" }, { value: "G:Fastball", label: "Fastballs" }, { value: "G:Breaking", label: "Breaking balls" }, { value: "G:Offspeed", label: "Offspeed" }, ...PITCH_TYPES.map((t) => ({ value: t as string, label: PITCH_TYPE_NAME[t], group: "Types" }))]} /> : null}
        {filter.pitcherHand || second === "hand" ? null : <Select label="Pitcher hand" value={l.hand} onChange={(hand) => set({ hand })} options={[{ value: "ALL", label: "RHP and LHP" }, { value: "R", label: "vs RHP" }, { value: "L", label: "vs LHP" }]} />}
        {bats === "S" ? <Select label="Batting side" value={l.side} onChange={(s) => set({ side: s })} options={[{ value: "ALL", label: "Both sides" }, { value: "R", label: "Batting right" }, { value: "L", label: "Batting left" }]} /> : null}
        <Select label="Result" value={l.result} onChange={(result) => set({ result })} options={[{ value: "ALL", label: "All results" }, { value: "swing", label: "Swings" }, { value: "take", label: "Takes" }, { value: "StrikeSwinging", label: "Swings and misses" }, { value: "StrikeCalled", label: "Called strikes" }, { value: "FoulBall", label: "Fouls" }, { value: "InPlay", label: "In play" }]} />
        {lab("Velocity", <><input className={`${inputCls} num w-16`} inputMode="numeric" placeholder="min" value={l.lo} onChange={(e) => set({ lo: e.target.value })} aria-label="Minimum velocity" />to<input className={`${inputCls} num w-16`} inputMode="numeric" placeholder="max" value={l.hi} onChange={(e) => set({ hi: e.target.value })} aria-label="Maximum velocity" /></>)}
        {dirty ? <Button variant="ghost" onClick={() => setL(NONE)}>Clear</Button> : null}
      </div>
      <div ref={box} className="flex flex-wrap justify-center gap-8 pt-4">
        {map(first, second === "hand" ? `${name} vs RHP` : second === "strikes" ? `${name}, under two strikes` : name)}
        {second === "none" ? null : second === "diff" && grid !== "points" && grid !== "smooth" ? map(mine, `Gap to ${matesLabel.toLowerCase()}`, mates) : map(other, second === "hand" ? `${name} vs LHP` : second === "strikes" ? `${name}, two strikes` : matesLabel, undefined, second === "hand" || second === "strikes" ? undefined : "mates")}
      </div>
      {grid === "points" ? <PitchLegend className="justify-center pt-3" /> : <p className="pt-3 text-center text-[13px] text-ink-3"><Term id={metric} full />. n is the number of chances. Faded regions have under {filters.minN}. Select a region to see the pitches.</p>}
    </Section>
  );
}
function Points({ where, view, side, onPick }: { where: string; view: View; side: string | null; onPick: (uid: string) => void }) {
  const q = useQuery<PitchPoint>(`SELECT ${POINT_COLS} FROM enriched_pitches WHERE ${where} AND has_loc ORDER BY game_date DESC, pitch_uid LIMIT 1200`);
  if (!q.data) return <Skeleton className="mx-auto aspect-[8/9] h-auto max-w-[400px]" />;
  return <><StrikeZonePlot pitches={q.data} view={view} side={side} onPitch={(p) => onPick(p.pa_uid)} /><p className="num text-center text-[13px] text-ink-3">{q.data.length === 1200 ? "Most recent 1,200 pitches" : `${q.data.length} pitches`}</p></>;
}
