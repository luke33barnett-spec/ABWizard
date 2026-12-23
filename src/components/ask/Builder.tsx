"use client";

import { useState, type ReactNode } from "react";
import { useData } from "@/components/providers/DataProvider";
import { PlayerPicker } from "@/components/shell/PlayerPicker";
import { Button, inputCls, Pop, Select } from "@/components/ui";
import type { AskIntent, AskQuery, SplitBy } from "@/lib/ask/types";
import { COUNTS, displayName, PITCH_TYPE_NAME, PITCH_TYPES } from "@/lib/baseball";
import type { PitchFilter } from "@/lib/stats/filters";
import { isMetricId, METRIC_IDS, METRICS, type MetricId } from "@/lib/stats/registry";

export const BLANK: AskQuery = { intent: "leaderboard", metrics: ["chase"], players: [], filter: {} };
const SHOW: { value: AskIntent; label: string; needs: "any" | "one" | "two" | "team" }[] = [
  { value: "stat", label: "One number", needs: "any" }, { value: "vs_team", label: "Against teammates", needs: "one" }, { value: "leaderboard", label: "Ranking of hitters", needs: "team" },
  { value: "compare", label: "Hitters side by side", needs: "two" }, { value: "split", label: "Broken down by", needs: "any" }, { value: "trend", label: "Trend over time", needs: "any" }, { value: "sequence", label: "Pitch sequences", needs: "any" }, { value: "search", label: "List the pitches", needs: "any" },
];
const SPLITS: [SplitBy, string][] = [["pitchType", "Pitch type"], ["pitchFamily", "Pitch family"], ["count", "Count"], ["countGroup", "Count group"], ["hand", "Pitcher hand"], ["attackZone", "Zone"], ["location", "Location"], ["velocity", "Velocity"], ["season", "Season"], ["outs", "Outs"]];
const LOC: [string, string, PitchFilter][] = [["heart", "Heart", { attackZones: ["Heart"] }], ["shadow", "Shadow", { attackZones: ["Shadow"] }], ["in", "In the zone", { inZone: true }], ["out", "Out of the zone", { inZone: false }], ["ui", "Up and in", { vertical: ["Up"], horizontal: ["In"] }], ["ua", "Up and away", { vertical: ["Up"], horizontal: ["Away"] }], ["di", "Down and in", { vertical: ["Down"], horizontal: ["In"] }], ["da", "Down and away", { vertical: ["Down"], horizontal: ["Away"] }], ["up", "Up", { vertical: ["Up"] }], ["down", "Down", { vertical: ["Down"] }], ["below", "Below the zone", { beyond: ["below"] }]];
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The same AskQuery the question box produces, as form controls. */
export function Builder({ value, onChange, onRun }: { value: AskQuery; onChange: (q: AskQuery) => void; onRun: () => void }) {
  const { ctx } = useData();
  const [pop, setPop] = useState(0);
  const q = value, f = q.filter;
  const setF = (p: Partial<PitchFilter>) => onChange({ ...q, filter: Object.fromEntries(Object.entries({ ...f, ...p }).filter(([, v]) => v !== undefined)) as PitchFilter });
  const n = q.players.length;
  const views = SHOW.filter((s) => s.needs === "any" || (s.needs === "one" && n === 1) || (s.needs === "two" && n >= 2) || (s.needs === "team" && n === 0));
  const view = views.some((v) => v.value === q.intent) ? q.intent : "";
  const players = (p: string[]) => onChange({ ...q, players: p, intent: p.length > 1 ? "compare" : p.length === 1 && ["leaderboard", "compare"].includes(q.intent) ? "vs_team" : !p.length && ["compare", "vs_team"].includes(q.intent) ? "leaderboard" : q.intent });
  const pitch = f.pitchTypes?.length === 1 && !f.pitchGroups ? f.pitchTypes[0] : f.pitchGroups?.length === 1 && !f.pitchTypes ? `G:${f.pitchGroups[0]}` : f.pitchTypes || f.pitchGroups ? "other" : "ALL";
  const count = f.twoStrikes ? "2K" : f.counts?.length === 1 ? f.counts[0] : f.buckets?.length === 1 ? `B:${f.buckets[0]}` : f.counts || f.buckets || f.twoStrikes === false ? "other" : "ALL";
  const locOf = LOC.find(([, , x]) => same(x.attackZones, f.attackZones) && same(x.inZone, f.inZone) && same(x.vertical, f.vertical) && same(x.horizontal, f.horizontal) && same(x.beyond, f.beyond));
  const loc = locOf?.[0] ?? (f.attackZones || f.inZone !== undefined || f.vertical || f.horizontal || f.beyond ? "other" : "ALL");
  const per = f.lastPA ? `pa:${f.lastPA}` : f.lastGames ? `g:${f.lastGames}` : f.dateFrom || f.dateTo ? ctx.seasons.find((s) => s.from === f.dateFrom && s.to === f.dateTo)?.id ?? "dates" : "bar";
  const other = { value: "other", label: "As asked" };
  const setPer = (v: string) => { const o = { lastPA: undefined, lastGames: undefined, dateFrom: undefined, dateTo: undefined }; const s = ctx.seasons.find((x) => x.id === v); setF(s ? { ...o, dateFrom: s.from, dateTo: s.to } : v.startsWith("pa:") ? { ...o, lastPA: Number(v.slice(3)) } : v.startsWith("g:") ? { ...o, lastGames: Number(v.slice(2)) } : v === "dates" ? { ...o, dateFrom: ctx.seasons[0]?.from } : o); };
  const num = (v: string) => (v && Number.isFinite(Number(v)) ? Number(v) : undefined);
  const lab = (t: string, c: ReactNode) => <div className="grid grid-cols-[92px_minmax(0,1fr)] items-start gap-2"><span className="pt-2 text-sm text-ink-2">{t}</span><div className="min-w-0">{c}</div></div>;
  const metric = q.metrics[0] ?? "chase";
  return (
    <form className="space-y-2.5" onSubmit={(e) => { e.preventDefault(); onRun(); }}>
      {lab("Who", <div className="flex flex-wrap gap-1.5">{q.players.map((p) => <Button key={p} size="sm" onClick={() => players(q.players.filter((x) => x !== p))} aria-label={`Remove ${displayName(p)}`}>{displayName(p)} ×</Button>)}{n < 4 ? <Pop key={pop} trigger={<Button size="sm" variant="ghost">{n ? "Add" : "Whole team. Choose a hitter"}</Button>}><PlayerPicker autoFocus exclude={q.players} onPick={(p) => { players([...q.players, p]); setPop((x) => x + 1); }} /></Pop> : null}</div>)}
      {lab("Statistic", <Select className="w-full" label="Statistic" value={metric} onChange={(m) => onChange({ ...q, metrics: [m as MetricId, ...q.metrics.slice(1).filter((x) => x !== m)] })} options={METRIC_IDS.map((m) => ({ value: m as string, label: METRICS[m].name, group: METRICS[m].group }))} />)}
      {q.metrics.length > 1 ? lab("Also", <div className="flex flex-wrap gap-1.5">{q.metrics.slice(1).filter(isMetricId).map((m) => <Button key={m} size="sm" aria-label={`Remove ${METRICS[m].name}`} onClick={() => onChange({ ...q, metrics: q.metrics.filter((x) => x !== m) })}>{METRICS[m].abbr} ×</Button>)}</div>) : null}
      {lab("Show", <div className="flex gap-2"><Select className="flex-1" label="Show" value={view} onChange={(v) => v && onChange({ ...q, intent: v as AskIntent, ...(v === "split" && !q.splitBy ? { splitBy: "pitchType" as const } : {}), ...(v === "search" ? { searchUnit: "pitch" as const } : {}) })} options={[...(view ? [] : [{ value: "", label: "As asked" }]), ...views.map((v) => ({ value: v.value as string, label: v.label }))]} />{q.intent === "split" ? <Select label="Broken down by" value={q.splitBy ?? "pitchType"} onChange={(splitBy) => onChange({ ...q, splitBy })} options={SPLITS.map(([value, label]) => ({ value, label }))} /> : null}</div>)}
      {q.intent === "leaderboard" ? lab("Order", <Select label="Order" value={q.sort ?? "descending"} onChange={(sort) => onChange({ ...q, sort, byQuality: undefined })} options={[{ value: "descending", label: "Highest first" }, { value: "ascending", label: "Lowest first" }]} />) : null}
      {lab("Pitch", <Select className="w-full" label="Pitch" value={pitch} onChange={(v) => v !== "other" && setF({ pitchTypes: v === "ALL" || v.startsWith("G:") ? undefined : [v as never], pitchGroups: v.startsWith("G:") ? [v.slice(2) as never] : undefined })} options={[...(pitch === "other" ? [other] : []), { value: "ALL", label: "All pitches" }, { value: "G:Fastball", label: "Fastballs" }, { value: "G:Breaking", label: "Breaking balls" }, { value: "G:Offspeed", label: "Offspeed" }, ...PITCH_TYPES.map((t) => ({ value: t as string, label: PITCH_TYPE_NAME[t], group: "Types" }))]} />)}
      {lab("Count", <Select className="w-full" label="Count" value={count} onChange={(v) => v !== "other" && setF({ twoStrikes: v === "2K" ? true : undefined, counts: COUNTS.includes(v as never) ? [v as never] : undefined, buckets: v.startsWith("B:") ? [v.slice(2) as never] : undefined })} options={[...(count === "other" ? [other] : []), { value: "ALL", label: "All counts" }, { value: "2K", label: "Two strikes" }, { value: "B:Hitter Ahead", label: "Hitter ahead" }, { value: "B:Even", label: "Even" }, { value: "B:Pitcher Ahead", label: "Hitter behind" }, ...COUNTS.map((c) => ({ value: c as string, label: c, group: "Counts" }))]} />)}
      {lab("Zone", <Select className="w-full" label="Zone" value={loc} onChange={(v) => v !== "other" && setF({ attackZones: undefined, inZone: undefined, vertical: undefined, horizontal: undefined, beyond: undefined, ...(LOC.find((l) => l[0] === v)?.[2] ?? {}) })} options={[...(loc === "other" ? [other] : []), { value: "ALL", label: "Anywhere" }, ...LOC.map(([value, label]) => ({ value, label }))]} />)}
      {lab("Pitcher", <Select className="w-full" label="Pitcher hand" value={f.pitcherHand ?? "ALL"} onChange={(v) => setF({ pitcherHand: v === "ALL" ? undefined : v })} options={[{ value: "ALL" as "ALL" | "R" | "L", label: "RHP and LHP" }, { value: "R", label: "RHP" }, { value: "L", label: "LHP" }]} />)}
      {lab("Velocity", <span className="flex items-center gap-2 text-sm text-ink-2"><input className={`${inputCls} num w-full`} inputMode="decimal" placeholder="from mph" aria-label="Velocity from" value={f.veloMin ?? f.veloOver ?? ""} onChange={(e) => setF({ veloMin: num(e.target.value), veloOver: undefined })} />to<input className={`${inputCls} num w-full`} inputMode="decimal" placeholder="to mph" aria-label="Velocity to" value={f.veloMax ?? f.veloUnder ?? ""} onChange={(e) => setF({ veloMax: num(e.target.value), veloUnder: undefined })} /></span>)}
      {lab("Dates", <div className="space-y-2"><Select className="w-full" label="Dates" value={per} onChange={setPer} options={[{ value: "bar", label: "Same as the filter bar" }, ...ctx.seasons.map((s) => ({ value: s.id, label: s.label })), ...[25, 50, 100].map((k) => ({ value: `pa:${k}`, label: `Last ${k} PA` })), { value: "g:5", label: "Last 5 games" }, { value: "g:10", label: "Last 10 games" }, ...(per.startsWith("pa:") && !["pa:25", "pa:50", "pa:100"].includes(per) ? [{ value: per, label: `Last ${per.slice(3)} PA` }] : []), { value: "dates", label: "Choose dates" }]} />{per === "dates" ? <span className="flex gap-2"><input type="date" aria-label="From" className={`${inputCls} w-full`} value={f.dateFrom ?? ""} onChange={(e) => setF({ dateFrom: e.target.value || undefined })} /><input type="date" aria-label="To" className={`${inputCls} w-full`} value={f.dateTo ?? ""} onChange={(e) => setF({ dateTo: e.target.value || undefined })} /></span> : null}</div>)}
      {!n ? lab("Min PA", <input className={`${inputCls} num w-full`} inputMode="numeric" placeholder="Same as the filter bar" aria-label="Minimum plate appearances" value={q.minimumOverallPA ?? ""} onChange={(e) => onChange({ ...q, minimumOverallPA: num(e.target.value) })} />) : null}
      <div className="flex gap-2 pt-1"><Button type="submit" variant="primary">Get answer</Button><Button variant="ghost" onClick={() => onChange(BLANK)}>Clear</Button></div>
    </form>
  );
}
