"use client";

import { bucketRows, familyRows, pitchTypeRows, useDrill, useMine, type PanelProps } from "@/components/hitter/common";
import { useData } from "@/components/providers/DataProvider";
import { useInspector } from "@/components/providers/InspectorProvider";
import { ErrorNote, Section, Skeleton } from "@/components/ui";
import { Diff, gap, Term, Val } from "@/components/ui/metric";
import { Bars, type BarItem } from "@/components/viz/Charts";
import { CountMatrix } from "@/components/viz/Counts";
import { ZoneMap } from "@/components/viz/ZoneMap";
import { useQuery, useSplits } from "@/hooks/useQuery";
import { displayName, fmtDate, PITCH_TYPE_NAME } from "@/lib/baseball";
import { GROUP_COLOR } from "@/lib/color";
import { matesOf } from "@/lib/profile";
import { readMetric, type MetricId } from "@/lib/stats/registry";

const M: MetricId[] = ["freeze"];
const TOP: MetricId[] = ["freeze", "heart_take", "two_strike_freeze", "first_pitch_strike_swing", "k_looking"];
const VELO = "CASE WHEN pitch_group = 'Fastball' AND rel_speed >= 95 THEN '95+' WHEN pitch_group = 'Fastball' AND rel_speed >= 92 THEN '92' WHEN pitch_group = 'Fastball' AND rel_speed >= 88 THEN '88' WHEN pitch_group = 'Fastball' AND rel_speed > 0 THEN '<88' END";

export function Freeze({ hitter, roster }: PanelProps) {
  const { filters, where } = useData();
  const mine = useMine(hitter);
  const drill = useDrill(hitter);
  const { openPa, openSet } = useInspector();
  const count = useSplits(hitter, { c: "count_str" }, M);
  const type = useSplits(hitter, { t: "pitch_type" }, M);
  const type2 = useSplits(hitter, { t: "pitch_type" }, M, "two_strikes");
  const cell = useSplits(hitter, { b: "count_bucket", g: "pitch_group" }, M);
  const velo = useSplits(hitter, { v: VELO }, M);
  const ks = useQuery(`SELECT pa_uid, CAST(game_date AS VARCHAR) AS d, pitcher_name, pitcher_throws, count_str, pitch_type, rel_speed, attack_zone, loc_vertical, loc_horizontal_rel FROM enriched_pitches WHERE ${mine} AND pa_is_k_looking AND is_pa_terminal_pitch ORDER BY game_date DESC, pa_uid LIMIT 60`);
  const me = roster.find((r) => r.batter_name === hitter);
  const mates = matesOf(roster, hitter, TOP);
  const bars = (s: typeof type.splits, rows: typeof pitchTypeRows, extra = "TRUE", color?: (k: string) => string): BarItem[] => rows.filter((r) => readMetric(s?.get(r.key)?.me, "freeze").den > 0).map((r) => ({ key: r.key, label: r.label, value: readMetric(s!.get(r.key)!.me, "freeze"), ref: readMetric(s!.get(r.key)!.mates, "freeze"), color: color?.(r.key), onClick: () => drill("freeze", `${r.cond} AND ${extra}`, r.title) }));
  const typeColor = (k: string) => GROUP_COLOR[["FF", "SI", "FC"].includes(k) ? "Fastball" : ["SL", "ST", "CU"].includes(k) ? "Breaking" : "Offspeed"];
  const veloRows = [["<88", "Under 88 mph", "rel_speed < 88"], ["88", "88–91.9 mph", "rel_speed >= 88 AND rel_speed < 92"], ["92", "92–94.9 mph", "rel_speed >= 92 AND rel_speed < 95"], ["95+", "95+ mph", "rel_speed >= 95"]].map(([key, label, c]) => ({ key, label, title: `Fastballs, ${label}`, cond: `pitch_group = 'Fastball' AND ${c}` }));
  const cells = cell.splits ? bucketRows.flatMap((b) => familyRows.map((g) => { const s = cell.splits!.get(`${b.key}|${g.key}`); const v = readMetric(s?.me, "freeze"), t = readMetric(s?.mates, "freeze"); return { b, g, v, t, d: gap(v, t) }; })).filter((x) => x.v.den >= filters.minN && x.d !== null && x.d > 0).sort((x, y) => y.d! * Math.sqrt(y.v.den) - x.d! * Math.sqrt(x.v.den)).slice(0, 5) : [];
  if (count.error) return <ErrorNote error={count.error} retry={count.retry} />;
  return (
    <div className="space-y-5">
      <Section title="When he takes strikes" sub="A freeze is any take on a pitch in the strike zone. Early in the count that can be a plan; with two strikes it is a strikeout.">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-5">{TOP.map((m) => { const v = readMetric(me, m); return <div key={m}><dt className="text-sm text-ink-2"><Term id={m} full /></dt><dd className="text-2xl font-semibold"><Val v={v} stack className="items-start!" /></dd><dd className="text-[13px]"><Diff id={m} diff={gap(v, readMetric(mates, m))} label="vs teammates" /></dd></div>; })}</dl>
        {cells.length ? <div className="mt-5 border-t border-line pt-4"><h3 className="font-semibold">Takes more strikes than teammates here</h3><ul className="mt-1 divide-y divide-line">{cells.map((x) => <li key={x.b.key + x.g.key}><button type="button" onClick={() => drill("freeze", `${x.b.cond} AND ${x.g.cond}`, `${x.g.title}, ${x.b.title.toLowerCase()}`)} className="flex w-full flex-wrap items-baseline justify-between gap-x-4 py-2 text-left hover:underline"><span>{x.g.label}, {String(x.b.label).toLowerCase()}</span><span className="num"><Val v={x.v} /> <span className="text-sm text-ink-2">teammates {readable(x.t.value)}</span></span></button></li>)}</ul></div> : null}
      </Section>
      <div className="grid gap-5 xl:grid-cols-2">
        <Section title="Freeze rate by count">{count.splits ? <CountMatrix splits={count.splits} metric="freeze" mode="raw" minN={filters.minN} onPick={(c) => drill("freeze", `count_str = '${c}'`, `${c} counts`)} /> : <Skeleton className="h-80" />}</Section>
        <Section title="Where he takes strikes" sub="Freeze rate by location, catcher’s view"><ZoneMap title="Freeze rate by location" where={mine} metric="freeze" grid="3x3" minN={filters.minN} side={me?.side === "S" ? null : me?.side} onRegion={(w, l) => openSet({ title: `${displayName(hitter)}: ${l}`, where: `${mine} AND ${w} AND is_decision`, highlight: "is_take" })} /></Section>
        <Section title="By pitch type">{type.splits ? <Bars items={bars(type.splits, pitchTypeRows, "TRUE", typeColor)} max={1} /> : <Skeleton />}</Section>
        <Section title="By pitch type with two strikes">{type2.splits ? <Bars items={bars(type2.splits, pitchTypeRows, "two_strikes", typeColor)} max={1} /> : <Skeleton />}</Section>
        <Section title="By fastball velocity">{velo.splits ? <Bars items={bars(velo.splits, veloRows)} max={1} /> : <Skeleton />}</Section>
        <Section title="Called third strikes" sub={ks.data ? `${ks.data.length}${ks.data.length === 60 ? "+" : ""} strikeouts looking` : undefined}>
          {ks.data?.length ? <div className="max-h-80 overflow-auto"><table className="tbl"><thead><tr><th scope="col">Date</th><th className="l">Pitcher</th><th>Count</th><th className="l">Pitch</th><th className="l">Location</th></tr></thead><tbody>{ks.data.map((k) => <tr key={String(k.pa_uid)} className="cursor-pointer" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && openPa(String(k.pa_uid))} onClick={() => openPa(String(k.pa_uid))}><td>{fmtDate(k.d as string)}</td><td className="l">{displayName(k.pitcher_name as string)} ({k.pitcher_throws as string}HP)</td><td>{k.count_str as string}</td><td className="l">{PITCH_TYPE_NAME[k.pitch_type as string] ?? "—"} {k.rel_speed ? Number(k.rel_speed).toFixed(0) : ""}</td><td className="l">{k.loc_vertical ? `${k.loc_vertical}, ${String(k.loc_horizontal_rel).toLowerCase()} (${k.attack_zone})` : "Not tracked"}</td></tr>)}</tbody></table></div> : ks.data ? <p className="text-ink-2">None with these filters.</p> : <Skeleton />}
        </Section>
      </div>
      <WhereNote hitter={hitter} where={where} />
    </div>
  );
}
const readable = (v: number | null) => (v === null ? "—" : `${(v * 100).toFixed(1)}%`);

/** What came right before the pitches he froze on. */
function WhereNote({ hitter, where }: { hitter: string; where: string }) {
  const s = useSplits(hitter, { p: "prev_pitch_group", g: "pitch_group" }, M, undefined, where);
  const drill = useDrill(hitter);
  const items = s.splits ? familyRows.flatMap((p) => familyRows.map((g) => ({ p, g, s: s.splits!.get(`${p.key}|${g.key}`) }))).filter((x) => readMetric(x.s?.me, "freeze").den >= 5).map((x) => ({ key: x.p.key + x.g.key, label: `${x.p.title} → ${x.g.title}`, value: readMetric(x.s!.me, "freeze"), ref: readMetric(x.s!.mates, "freeze"), color: GROUP_COLOR[x.g.key], onClick: () => drill("freeze", `prev_pitch_group = '${x.p.key}' AND ${x.g.cond}`, `${x.g.title} after ${x.p.title.toLowerCase()}`) })) : [];
  return <Section title="What came before" sub="Freeze rate on a strike, by the pitch just before it">{s.splits ? <Bars items={items} max={1} labelWidth={170} /> : <Skeleton />}</Section>;
}
