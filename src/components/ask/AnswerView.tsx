"use client";

import Link from "next/link";
import { useState } from "react";
import { Bars, LineChart } from "@/components/viz/Charts";
import { PitchLegend, POINT_COLS, StrikeZonePlot, type PitchPoint } from "@/components/viz/StrikeZone";
import { useData } from "@/components/providers/DataProvider";
import { useInspector } from "@/components/providers/InspectorProvider";
import { Button, Skeleton, Tag } from "@/components/ui";
import { Val } from "@/components/ui/metric";
import { useQuery } from "@/hooks/useQuery";
import type { Answer, AnswerChart, Cell } from "@/lib/ask/engine";
import { displayName, hitterHref } from "@/lib/baseball";
import { METRICS, type MetricValue } from "@/lib/stats/registry";

const isVal = (c: Cell): c is MetricValue => typeof c === "object" && c !== null && "den" in c;

export function AnswerView({ a, onAsk }: { a: Answer; onAsk?: (q: string) => void }) {
  const { openSet } = useInspector();
  const { teamLabel, periodText } = useData();
  const [calc, setCalc] = useState(false);
  const m = a.metrics[0] ? METRICS[a.metrics[0]] : null;
  const see = (where: string, title: string) => openSet({ title, sub: "Pitches behind this answer", where, metric: m && m.kind !== "composite" ? a.metrics[0] : undefined, highlight: m?.kind === "rate" ? m.num : undefined });
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <p className="num max-w-[70ch] text-[22px] font-semibold leading-8 tracking-tight">{a.headline}</p>
        {a.sentences.map((s) => <p key={s} className="num max-w-[80ch] text-base text-ink-2">{s}</p>)}
        {a.warnings.map((w) => <p key={w} className="text-sm text-warn">{w}</p>)}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-sm"><span className="text-ink-3">Based on</span><Tag title="From the filter bar">{a.query.players.length ? a.query.players.map(displayName).join(" and ") : teamLabel}</Tag>{a.filters.some((f) => /date|last/i.test(f.key)) ? null : <Tag title="From the filter bar">{periodText}</Tag>}{a.filters.map((f) => <Tag key={f.source + f.key} tone={f.source === "question" ? "accent" : "neutral"} title={f.source === "question" ? "From your question" : "From the filter bar"}>{f.label}</Tag>)}</div>
      {a.chart ? <Chart c={a.chart} title={a.headline} /> : null}
      {a.table && a.table.rows.length ? (
        <div className="max-h-[520px] overflow-auto border-y border-line"><table className="tbl pin"><thead><tr>{a.table.columns.map((c) => <th key={c.key} scope="col" title={c.metric ? METRICS[c.metric].name : undefined}>{c.label}</th>)}</tr></thead>
          <tbody>{a.table.rows.map((r) => <tr key={r.key} className={r.muted ? "text-ink-3" : undefined}>{a.table!.columns.map((c, i) => <td key={c.key}>{i === 0 ? <span className="flex items-center gap-3">{r.hitter ? <Link className="font-medium hover:underline" href={hitterHref(r.hitter)}>{r.label}</Link> : <span className="font-medium">{r.label}</span>}{r.drill ? <button type="button" className="text-[13px] text-accent hover:underline" onClick={() => see(r.drill!, r.label)}>pitches</button> : null}</span> : isVal(r.cells[c.key]) ? <Val v={r.cells[c.key] as MetricValue} /> : ((r.cells[c.key] as string | number | null) ?? "—")}</td>)}</tr>)}</tbody></table></div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {a.match ? <Button onClick={() => see(a.match!.where, `Matching ${a.match!.label}`)}>View matching {a.match.unit === "pa" ? "plate appearances" : "pitches"}</Button> : null}
        {a.calculations.length ? <Button variant="ghost" aria-expanded={calc} onClick={() => setCalc((x) => !x)}>{calc ? "Hide" : "View"} calculation</Button> : null}
        <span className="ml-auto text-sm text-ink-3">Calculated directly from your imported pitch data.</span>
      </div>
      {calc ? <div className="space-y-3 rounded-md bg-surface-2 p-4 text-sm">{a.metrics.map((id) => <p key={id}><strong className="font-medium">{METRICS[id].name}.</strong> {METRICS[id].numerator} divided by {METRICS[id].denominator.toLowerCase()}. {METRICS[id].missing}</p>)}{a.calculations.map((c, i) => <details key={i}><summary className="font-medium">{c.title}</summary><pre className="mt-1 overflow-x-auto whitespace-pre-wrap font-mono text-[12px] text-ink-2">{c.sql}{c.params.length ? `\n\nValues: ${c.params.map((p) => JSON.stringify(p)).join(", ")}` : ""}</pre></details>)}</div> : null}
      {a.notes.length ? <ul className="max-w-[85ch] space-y-1 text-sm text-ink-3">{a.notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
      {onAsk && a.suggestions.length ? <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4"><span className="text-sm text-ink-3">Ask next</span>{a.suggestions.map((s) => <Button key={s} size="sm" onClick={() => onAsk(s)}>{s}</Button>)}</div> : null}
    </div>
  );
}

function Chart({ c, title }: { c: AnswerChart; title: string }) {
  if (c.type === "bars") return <div className="max-w-3xl"><Bars labelWidth={170} refLabel={c.reference?.label} items={c.items.map((i, k) => ({ key: `${i.label}${k}`, label: i.highlight ? <strong>{i.label}</strong> : i.label, value: i.value, color: i.highlight || !c.items.some((x) => x.highlight) ? undefined : "var(--line-strong)", ref: c.reference ? { id: c.metric, value: c.reference.value, num: 0, den: 0 } : null }))} /></div>;
  if (c.type === "line") return <LineChart id={c.metric} title={title} xLabel="Window, oldest to newest" height={250} series={[{ name: METRICS[c.metric].name, color: "var(--mark)", points: c.points.map((p, i) => ({ x: i + 1, date: null, value: { id: c.metric, value: p.value, num: p.num, den: p.den } })) }]} refs={c.reference ? [c.reference] : []} />;
  return <ZoneChart where={c.where} />;
}
function ZoneChart({ where }: { where: string }) {
  const { openPa } = useInspector();
  const q = useQuery<PitchPoint>(`SELECT ${POINT_COLS} FROM enriched_pitches WHERE (${where}) AND has_loc ORDER BY game_date DESC, pitch_uid LIMIT 600`);
  if (!q.data) return <Skeleton className="h-80 max-w-sm" />;
  const s = new Set(q.data.map((p) => p.batter_side));
  return <div className="max-w-md"><StrikeZonePlot pitches={q.data} side={s.size === 1 ? [...s][0] : null} onPitch={(p) => openPa(p.pa_uid)} /><PitchLegend className="justify-center" /><p className="text-center text-[13px] text-ink-3">{q.data.length === 600 ? "Most recent 600 located pitches" : `${q.data.length} located pitches`}, catcher’s view</p></div>;
}
