"use client";

import { useMemo, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import type { PanelProps } from "@/components/hitter/common";
import { useData } from "@/components/providers/DataProvider";
import { Button, ErrorNote, inputCls, Section, Select, Skeleton } from "@/components/ui";
import { Diff, Term, Val } from "@/components/ui/metric";
import { LineChart } from "@/components/viz/Charts";
import { PngButton } from "@/components/viz/png";
import { useQuery } from "@/hooks/useQuery";
import { fmtDate } from "@/lib/baseball";
import { Binder, mergeFilters } from "@/lib/stats/filters";
import { matesOf } from "@/lib/profile";
import { fmtDiff, METRICS, readMetric, type MetricId } from "@/lib/stats/registry";
import { perPaSql, rolling, toGames } from "@/lib/stats/rolling";
import { changes, cutRows, describeChanges, TREND_METRICS, type Cut } from "@/lib/trends";

export function usePerPa(hitter: string | null) {
  const { filter } = useData();
  const sql = useMemo(() => (hitter ? perPaSql(mergeFilters(filter, { batters: [hitter] }), TREND_METRICS, new Binder(true)) : null), [filter, hitter]);
  return useQuery(sql);
}
export const WINDOWS = [{ value: "pa:10", label: "10 PA" }, { value: "pa:25", label: "25 PA" }, { value: "pa:50", label: "50 PA" }, { value: "pa:100", label: "100 PA" }, { value: "g:5", label: "5 games" }, { value: "g:10", label: "10 games" }, { value: "custom", label: "Custom PA" }];

export function Trends({ hitter, roster }: PanelProps) {
  const { ctx, user, updateUser } = useData();
  const q = usePerPa(hitter);
  const [metric, setMetric] = useState<MetricId>("chase");
  const [win, setWin] = useState("pa:50");
  const [custom, setCustom] = useState(40);
  const [cut, setCut] = useState<string>(ctx.seasons.length > 1 ? "seasons" : "recent:50");
  const [date, setDate] = useState("");
  const [ra, setRa] = useState<[string, string]>(["", ""]);
  const [rb, setRb] = useState<[string, string]>(["", ""]);
  const [note, setNote] = useState({ date: "", text: "" });
  const box = useRef<HTMLDivElement>(null);
  const rows = q.data;
  const [unit, n] = win === "custom" ? ["pa", custom] : [win.split(":")[0], Number(win.split(":")[1])];
  const units = useMemo(() => (rows ? (unit === "g" ? toGames(rows, TREND_METRICS) : rows) : null), [rows, unit]);
  const line = useMemo(() => (units ? rolling(units, metric, Math.max(1, n)) : null), [units, metric, n]);
  const mates = readMetric(matesOf(roster, hitter, [metric]), metric);
  const notes = user.annotations.filter((a) => a.hitter === hitter).sort((a, b) => a.date.localeCompare(b.date));
  const marks = units ? notes.map((a) => { let x = 0, hit = 0; for (const r of units) { if (!r.done) continue; x++; if (!hit && String(r.d ?? "") >= a.date) hit = x; } return { x: hit, label: `${fmtDate(a.date)}: ${a.text}` }; }).filter((m) => m.x) : [];
  const [s1, s2] = ctx.seasons.slice(-2);
  const c: Cut | null = cut === "halves" ? { kind: "halves" } : cut.startsWith("recent:") ? { kind: "recent", n: Number(cut.slice(7)) } : cut === "date" ? (date ? { kind: "date", date } : null) : cut === "ranges" ? (ra[0] || ra[1]) && (rb[0] || rb[1]) ? { kind: "ranges", a: ra, b: rb } : null : s2 ? { kind: "ranges", a: [s1.from, s1.to], b: [s2.from, s2.to], labels: [s1.label, s2.label] } : null;
  const sides = rows && c ? cutRows(rows, c) : null;
  const ch = sides ? changes(sides) : null;
  const pas = (r: typeof rows) => r?.filter((x) => x.done).length ?? 0;
  const day = (v: string, on: (v: string) => void, label: string) => <input type="date" aria-label={label} className={inputCls} value={v} onChange={(e) => on(e.target.value)} />;
  const add = () => { if (!note.date || !note.text.trim()) return; updateUser((u) => ({ ...u, annotations: [...u.annotations, { id: crypto.randomUUID(), hitter, date: note.date, text: note.text.trim().slice(0, 300) }] })); setNote({ date: "", text: "" }); };
  if (q.error) return <ErrorNote error={q.error} retry={q.retry} />;
  return (
    <div className="space-y-5">
      <Section title="Rolling trend" sub={`Each point pools the ${n} ${unit === "g" ? "games" : "plate appearances"} ending there. Nothing is drawn until the window is full.`} actions={<><Select label="Statistic" value={metric} onChange={setMetric} options={TREND_METRICS.map((m) => ({ value: m, label: METRICS[m].name }))} /><Select label="Window" value={win} onChange={setWin} options={WINDOWS} />{win === "custom" ? <input type="number" min={5} max={400} aria-label="Window size in plate appearances" className={`${inputCls} num w-20`} value={custom} onChange={(e) => setCustom(Math.max(1, Math.min(400, Number(e.target.value) || 1)))} /> : null}<PngButton target={box} title={`Rolling ${METRICS[metric].name}`} /></>}>
        <div ref={box}>{line ? <LineChart id={metric} title={`Rolling ${METRICS[metric].name}`} xLabel={unit === "g" ? "Game" : "Plate appearance"} series={[{ name: "Hitter", color: "var(--mark)", points: line.map((p) => ({ x: p.at, value: p.value, date: p.date, from: p.from })) }]} refs={mates.value === null ? [] : [{ label: "Teammates", value: mates.value }]} marks={marks} /> : <Skeleton className="h-72" />}</div>
        <p className="text-[13px] text-ink-3">Hover, or focus the chart and use the arrow keys, for the value, fraction and dates of each window.</p>
      </Section>
      <Section title="Compare two periods" actions={<Select label="Compare" value={cut} onChange={setCut} options={[...(s2 ? [{ value: "seasons", label: `${s1.label} and ${s2.label}` }] : []), { value: "halves", label: "First and second half" }, ...[25, 50, 100].map((k) => ({ value: `recent:${k}`, label: `Last ${k} PA and the ${k} before` })), { value: "date", label: "Before and after a date" }, { value: "ranges", label: "Two date ranges" }]} />}>
        {cut === "date" ? <div className="mb-3">{day(date, setDate, "Date")}</div> : cut === "ranges" ? <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">{day(ra[0], (v) => setRa([v, ra[1]]), "First range from")}to{day(ra[1], (v) => setRa([ra[0], v]), "First range to")}<span className="px-1 text-ink-2">against</span>{day(rb[0], (v) => setRb([v, rb[1]]), "Second range from")}to{day(rb[1], (v) => setRb([rb[0], v]), "Second range to")}</div> : null}
        {ch && sides ? (
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
            <div className="overflow-x-auto"><table className="tbl"><thead><tr><th scope="col">Statistic</th><th>{sides.aLabel} ({pas(sides.a)} PA)</th><th>{sides.bLabel} ({pas(sides.b)} PA)</th><th>Change</th><th>95% range</th></tr></thead>
              <tbody>{ch.map((x) => <tr key={x.metric}><td><Term id={x.metric} full /></td><td><Val v={x.a} /></td><td><Val v={x.b} /></td><td className={x.clear && x.enough ? "font-semibold" : ""}><Diff id={x.metric} diff={x.diff} /></td><td className="text-ink-3">{x.interval ? `${fmtDiff(x.metric, x.interval.lo).replace(" pp", "")} to ${fmtDiff(x.metric, x.interval.hi)}` : "—"}</td></tr>)}</tbody></table></div>
            <div><h3 className="font-semibold">What changed</h3><ul className="mt-1 list-disc space-y-1.5 pl-5">{describeChanges(ch, sides).map((t) => <li key={t}>{t}</li>)}</ul>
              <p className="mt-3 text-sm text-ink-3">These describe what happened. They do not say why, and they do not predict what comes next. Pitchers faced, counts and pitch mix can differ between periods. A change is listed only when its 95% range leaves out zero.</p></div>
          </div>
        ) : rows ? <p className="text-ink-2">Choose the dates to compare.</p> : <Skeleton />}
      </Section>
      <Section title="Coaching notes" sub="Marked on the trend line. Saved in this browser and included in backups.">
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); add(); }}>{day(note.date, (d) => setNote((o) => ({ ...o, date: d })), "Note date")}<input className={`${inputCls} min-w-60 flex-1`} maxLength={300} placeholder="Approach change, mechanical change, practice emphasis" aria-label="Note" value={note.text} onChange={(e) => setNote((o) => ({ ...o, text: e.target.value }))} /><Button type="submit" disabled={!note.date || !note.text.trim()}>Add note</Button></form>
        <ul className="mt-2 divide-y divide-line">{notes.map((a) => <li key={a.id} className="flex items-center gap-3 py-2"><span className="num w-28 shrink-0 text-sm text-ink-2">{fmtDate(a.date)}</span><span className="flex-1">{a.text}</span><button type="button" className="text-sm text-accent hover:underline" onClick={() => { setCut("date"); setDate(a.date); }}>Compare before and after</button><Button size="sm" variant="ghost" aria-label="Delete note" onClick={() => updateUser((u) => ({ ...u, annotations: u.annotations.filter((x) => x.id !== a.id) }))}><Trash2 /></Button></li>)}</ul>
      </Section>
    </div>
  );
}
