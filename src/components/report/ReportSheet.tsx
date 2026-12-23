"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { bucketRows, handRows, pitchTypeRows, useMine, type SplitRow } from "@/components/hitter/common";
import { useTraits } from "@/components/hitter/Dna";
import { usePerPa } from "@/components/hitter/Trends";
import { useData } from "@/components/providers/DataProvider";
import { useScan } from "@/components/providers/ScanProvider";
import { MiniCounts, MiniDna } from "@/components/report/Mini";
import { LineChart } from "@/components/viz/Charts";
import { PitchLegend, POINT_COLS, StrikeZonePlot, type PitchPoint } from "@/components/viz/StrikeZone";
import { useQuery, useRoster, useSplits } from "@/hooks/useQuery";
import { COUNTS, displayName, fmtDate } from "@/lib/baseball";
import { matesOf, SIDE_LABEL, type RosterRow, type Split } from "@/lib/profile";
import { buildReport, type ReportItem } from "@/lib/report";
import { describeFilter } from "@/lib/stats/filters";
import { fmtDiff, fmtMetric, fmtValue, METRICS, readMetric, type MetricId } from "@/lib/stats/registry";
import { rolling } from "@/lib/stats/rolling";
import { changes, cutRows } from "@/lib/trends";
import { cn } from "@/lib/utils";

const STRIP: MetricId[] = ["ops", "k", "bb", "chase", "whiff", "heart_swing", "hard_hit"];
const PT: MetricId[] = ["pitches", "swing", "zone_swing", "chase", "whiff", "hard_hit", "avg_contact"];
const CT: MetricId[] = ["pitches", "swing", "freeze", "chase", "whiff"];
const FAMS = ["Fastball", "Breaking", "Offspeed"];

export interface ReportSheetProps {
  hitter: string;
  detailed: boolean;
  footer: boolean;
  notes: string;
  onNotes?: (v: string) => void;
  onReady?: (hitter: string, ready: boolean) => void;
}

/** One letter page of fixed size. Text is 8.5 pt or larger; `level` rises until the content fits. */
function Page({ children, footer, name, page, of }: { children: ReactNode; footer: boolean; name: string; page: number; of: number }) {
  return (
    <article data-theme="light" data-sheet={name} className="sheet mx-auto flex h-[11in] flex-col overflow-hidden border border-line-strong bg-surface px-[0.45in] pb-[0.3in] pt-[0.4in] text-[11.5px] leading-[1.35] text-ink shadow-lg">
      {children}
      <footer className="mt-2 flex shrink-0 justify-between border-t border-line pt-1.5 text-[10px] text-ink-3"><span>{footer ? "Confidential. For Alabama Baseball team use only. " : ""}Calculated from imported tracking data, not official statistics.</span><span className="num">{name}{of > 1 ? `, page ${page} of ${of}` : ""}</span></footer>
    </article>
  );
}
const H = ({ children }: { children: ReactNode }) => <h3 className="mb-1 mt-2.5 border-b border-line-strong pb-0.5 text-[13px] font-semibold first:mt-0">{children}</h3>;
function Items({ list, none }: { list: ReportItem[]; none: string }) {
  if (!list.length) return <p className="text-ink-2">{none}</p>;
  return <ul className="space-y-1.5">{list.map((i) => <li key={i.key} className="num"><p className="font-semibold">{i.observed}</p><p><span className="text-ink-3">Evidence: </span>{i.evidence}</p><p><span className="text-ink-3">Review: </span>{i.review}</p></li>)}</ul>;
}
function Grid({ rows, splits, metrics, head }: { rows: SplitRow[]; splits: Map<string, Split> | null; metrics: MetricId[]; head: string }) {
  const list = rows.filter((r) => splits?.get(r.key)?.me);
  return (
    <table className="num w-full text-right text-[11px] [&_td]:py-[2px] [&_th]:pb-0.5 [&_th]:font-medium [&_th]:text-ink-2">
      <thead><tr className="border-b border-line-strong"><th scope="col" className="text-left">{head}</th>{metrics.map((m) => <th key={m} scope="col">{m === "pitches" ? "Seen" : METRICS[m].abbr}</th>)}</tr></thead>
      <tbody>{list.map((r) => <tr key={r.key} className="border-b border-line"><td className="text-left">{r.label}</td>{metrics.map((m) => { const v = readMetric(splits!.get(r.key)!.me, m); const low = m !== "pitches" && v.den < (METRICS[m].minSample ?? 0); return <td key={m} className={low ? "italic text-ink-3" : undefined}>{fmtValue(m, v.value)}</td>; })}</tr>)}</tbody>
    </table>
  );
}

export function ReportSheet(p: ReportSheetProps) {
  const { roster } = useRoster();
  if (!roster) return <div className="sheet skeleton mx-auto h-[11in]" />;
  const me = roster.find((r) => r.batter_name === p.hitter);
  if (!me) return <Missing {...p} />;
  return <Sheet {...p} roster={roster} me={me} />;
}
function Missing({ hitter, onReady }: ReportSheetProps) {
  useEffect(() => onReady?.(hitter, true), [hitter, onReady]);
  return <div className="no-print sheet mx-auto rounded-lg border border-dashed border-line-strong p-6">{displayName(hitter)} has no pitches under the current filters, so there is no report.</div>;
}

function Sheet({ hitter, detailed, footer, notes, onNotes, onReady, roster, me }: ReportSheetProps & { roster: RosterRow[]; me: RosterRow }) {
  const { filters, filter, periodText, teamLabel } = useData();
  const mine = useMine(hitter);
  const traits = useTraits(hitter, roster);
  const counts = useSplits(hitter, { c: "count_str" }, CT);
  const types = useSplits(hitter, { t: "pitch_type" }, PT);
  const per = usePerPa(hitter);
  const pts = useQuery<PitchPoint>(`SELECT ${POINT_COLS} FROM enriched_pitches WHERE ${mine} AND has_loc AND ((in_zone = FALSE AND is_swing) OR (in_zone AND is_take)) ORDER BY game_date DESC, pitch_uid LIMIT 500`);
  const scan = useScan(true);
  const sides = useMemo(() => (per.data ? cutRows(per.data, { kind: "recent", n: 50 }) : null), [per.data]);
  const ch = useMemo(() => (sides ? changes(sides) : null), [sides]);
  // Start with the fullest version and drop items until the page fits, so nothing is ever clipped.
  const [level, setLevel] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  const limit = level >= 2 ? 1 : 2;
  const r = useMemo(() => buildReport({ hitter, roster, minPA: filters.minPA, traits: traits ?? [], findings: scan.result?.findings ?? null, changes: ch, sides, limit }), [hitter, roster, filters.minPA, traits, scan.result, ch, sides, limit]);
  const ready = Boolean(traits && counts.splits && types.splits && per.data && pts.data && (scan.result || scan.error));
  useEffect(() => {
    const el = body.current;
    if (!el || !ready) return;
    const o = new ResizeObserver(() => { if (el.scrollHeight > el.clientHeight + 1) setLevel((l) => Math.min(4, l + 1)); });
    [...el.children].forEach((c) => o.observe(c));
    return () => o.disconnect();
  }, [ready, level]);
  useEffect(() => { onReady?.(hitter, ready); }, [onReady, hitter, ready]);
  const name = displayName(hitter);
  const mates = matesOf(roster, hitter, STRIP);
  const chips = describeFilter({ ...filter, dateFrom: undefined, dateTo: undefined, lastPA: undefined, lastGames: undefined }).map((c) => c.label);
  const wait = !scan.result && !scan.error;
  const none = wait ? "Auto-Scout is still checking his pitches." : "Nothing here is supported by enough evidence.";
  const chase = pts.data?.filter((x) => x.pitch_call !== "StrikeCalled" && x.pitch_call !== "BallCalled" && x.pitch_call !== "HitByPitch") ?? [];
  const chased = new Set(chase.map((x) => x.pitch_uid));
  const froze = pts.data?.filter((x) => !chased.has(x.pitch_uid)) ?? [];
  const of = detailed ? 3 : 1;
  const side = me.side === "S" ? null : me.side;
  const head = (sub: string) => <header className="mb-2 flex items-end justify-between border-b-2 border-crimson pb-1.5"><div><h2 className="text-[25px] font-semibold leading-8 tracking-tight">{name}</h2><p className="num text-ink-2">{sub}</p></div><p className="text-right text-[11px] leading-4 text-ink-2"><strong className="text-[13px] text-crimson">Alabama Baseball</strong><br />Hitter development report<br />{fmtDate(new Date().toISOString())}</p></header>;
  return (
    <>
      <Page footer={footer} name={name} page={1} of={of}>
        {head([SIDE_LABEL[me.side ?? ""], periodText, `${fmtDate(me.first_date)} to ${fmtDate(me.last_date)}`, `${me.games} games, ${me.overall_pa} PA, ${readMetric(me, "pitches").den.toLocaleString()} pitches`].filter(Boolean).join(" · "))}
        <div ref={body} className="min-h-0 flex-1 overflow-hidden"><div>
          <dl className="num grid grid-cols-[1.7fr_repeat(7,1fr)] gap-x-2">
            <div><dt className="text-[10.5px] text-ink-2">AVG / OBP / SLG</dt><dd className="whitespace-nowrap text-[16px] font-semibold leading-5">{(["avg", "obp", "slg"] as const).map((m) => fmtValue(m, readMetric(me, m).value)).join(" / ")}</dd><dd className="text-[10px] text-ink-3">{readMetric(me, "avg").den} at-bats</dd></div>
            {STRIP.map((m) => { const v = readMetric(me, m); return <div key={m}><dt className="truncate text-[10.5px] text-ink-2">{METRICS[m].abbr}</dt><dd className="text-[16px] font-semibold leading-5">{fmtValue(m, v.value)}</dd><dd className="text-[10px] text-ink-3">team {fmtValue(m, readMetric(mates, m).value)}</dd></div>; })}
          </dl>
          {level < 4 ? <p className="num mt-2">{r.summary}</p> : null}
          <div className="mt-2.5 grid grid-cols-[minmax(0,1.18fr)_minmax(0,1fr)] gap-x-5">
            <div>
              <H>Primary strengths</H><Items list={r.strengths} none={none} />
              <H>Primary development opportunities</H><Items list={r.development} none={none} />
              <H>Count tendencies</H><Items list={r.counts} none={none} />
              <H>Sequence findings</H><Items list={r.sequences} none={none} />
              {level < 3 ? <><H>Recent development</H><p className="num text-[10.5px] text-ink-3">{sides ? `${sides.bLabel} against ${sides.aLabel.toLowerCase()}` : ""}</p>{r.trends.slice(0, limit).map((t) => <p key={t} className="num">{t}</p>)}</> : null}
            </div>
            <div>
              <H>Hitter DNA</H><MiniDna hitter={hitter} roster={roster} minPA={filters.minPA} />
              <p className="text-[10px] text-ink-3">Percentile among hitters in the imported data with {filters.minPA}+ PA. Longer is better.</p>
              <H>Swing rate by count</H>{counts.splits ? <MiniCounts splits={counts.splits} metric="swing" minN={filters.minN} /> : null}
              <p className="text-[10px] text-ink-3">Amber: swings more than teammates. Blue: less. Dashed: under {filters.minN} pitches.</p>
              <H>Pitch types</H><Grid head="Pitch" rows={pitchTypeRows} splits={types.splits} metrics={["pitches", "swing", "chase", "whiff", "hard_hit"]} />
              <H>Two-strike approach</H>
              {r.twoStrike.length ? <ul className="num space-y-0.5">{r.twoStrike.map((i) => <li key={i.key}><strong className="font-semibold">{i.observed}</strong> {level < 1 ? i.evidence : ""}</li>)}</ul> : <p className="text-ink-2">Too few two-strike pitches to describe.</p>}
              <H>Chase and freeze locations</H>
              <div className="grid grid-cols-2 gap-2">{([["Chased", chase], ["Strikes taken", froze]] as const).map(([t, l]) => <figure key={t}><figcaption className="num text-center text-[10.5px]"><strong className="font-semibold">{t}</strong> ({l.length})</figcaption><div className={cn("mx-auto", level >= 2 ? "max-w-[112px]" : "max-w-[136px]")}><StrikeZonePlot pitches={l} side={side} title={t} /></div></figure>)}</div>
              <PitchLegend className="justify-center gap-x-2! text-[9.5px]! [&>span:nth-child(n+4)]:hidden" />
            </div>
          </div>
          {r.video.length && level < 4 ? <><H>Suggested video review</H><ul className="num list-disc pl-4">{r.video.slice(0, level < 1 ? 3 : 2).map((i) => <li key={i.key}>{i.finding ? `${i.finding.value.den} ${METRICS[i.finding.metric].unit} in ${i.finding.pas} plate appearances: ` : ""}{i.observed}</li>)}</ul></> : null}
        </div></div>
        <section className="mt-2 h-[78px] shrink-0"><H>Coach notes</H>
          {onNotes ? <textarea value={notes} onChange={(e) => onNotes(e.target.value)} maxLength={600} placeholder="Type notes here. They print with the report." aria-label={`Coach notes for ${name}`} className="block h-[54px] w-full resize-none rounded border border-line bg-surface px-1.5 py-1 text-[11.5px] leading-[1.3] placeholder:text-ink-3 print:hidden" /> : null}
          <p className={cn("h-[54px] overflow-hidden whitespace-pre-wrap leading-[1.3]", onNotes && "hidden print:block")}>{notes}</p>
        </section>
      </Page>
      {detailed ? <Detail hitter={hitter} roster={roster} footer={footer} name={name} head={head} counts={counts.splits} types={types.splits} per={per.data} items={scan.result?.findings.filter((f) => f.hitter === hitter && f.evidence !== "Exploratory").slice(0, 6) ?? []} chips={[teamLabel, periodText, ...chips].join(", ")} /> : null}
    </>
  );
}

function Detail({ hitter, footer, name, head, counts, types, per, items, chips }: { hitter: string; roster: RosterRow[]; footer: boolean; name: string; head: (s: string) => ReactNode; counts: Map<string, Split> | null; types: Map<string, Split> | null; per: ReturnType<typeof usePerPa>["data"]; items: NonNullable<ReturnType<typeof useScan>["result"]>["findings"]; chips: string }) {
  const hand = useSplits(hitter, { h: "pitcher_throws" }, PT);
  const bucket = useSplits(hitter, { b: "count_bucket" }, PT);
  const seq = useSplits(hitter, { p: "prev_pitch_group", g: "pitch_group" }, ["pitches", "swing", "chase", "whiff"], "prev_pitch_group IS NOT NULL");
  const sides = per ? cutRows(per, { kind: "recent", n: 50 }) : null;
  const countRows: SplitRow[] = COUNTS.map((c) => ({ key: c, label: c, cond: "", title: c }));
  const seqRows: SplitRow[] = FAMS.flatMap((a) => FAMS.map((b) => ({ key: `${a}|${b}`, label: `${a} → ${b}`, cond: "", title: "" })));
  const mates = (rows: SplitRow[], s: Map<string, Split> | null, m: MetricId) => rows.filter((r) => s?.get(r.key)?.me).map((r) => { const x = s!.get(r.key)!, a = readMetric(x.me, m), b = readMetric(x.mates, m); return { r, a, b, d: a.value === null || b.value === null ? null : a.value - b.value }; });
  return (
    <>
      <Page footer={footer} name={name} page={2} of={3}>
        {head(`Counts and pitch types · ${chips}`)}
        <div className="min-h-0 flex-1">
          <H>Every count</H><Grid head="Count" rows={countRows} splits={counts} metrics={CT} />
          <H>Count groups</H><Grid head="Group" rows={bucketRows} splits={bucket.splits} metrics={PT} />
          <H>Pitch types</H><Grid head="Pitch" rows={pitchTypeRows} splits={types} metrics={PT} />
          <H>Pitcher hand</H><Grid head="Pitcher" rows={handRows} splits={hand.splits} metrics={PT} />
          <H>After the previous pitch</H><Grid head="Previous → this pitch" rows={seqRows} splits={seq.splits} metrics={["pitches", "swing", "chase", "whiff"]} />
          <p className="mt-1.5 text-[10px] text-ink-3">Italic gray: sample under the minimum for that statistic.</p>
          <H>Chase rate against teammates, by pitch</H>
          <ul className="num grid grid-cols-2 gap-x-6">{mates(pitchTypeRows, types, "chase").filter((x) => x.d !== null).map((x) => <li key={x.r.key} className="flex justify-between border-b border-line py-0.5"><span>{x.r.label}</span><span>{fmtMetric(x.a)}, {fmtDiff("chase", x.d)}</span></li>)}</ul>
        </div>
      </Page>
      <Page footer={footer} name={name} page={3} of={3}>
        {head(`Trends and findings · ${chips}`)}
        <div className="min-h-0 flex-1">
          <div className="grid grid-cols-2 gap-5">{(["chase", "whiff"] as const).map((m) => <div key={m}><H>{METRICS[m].name}, rolling 50 PA</H>{per ? <LineChart id={m} title={`Rolling ${METRICS[m].name}`} height={170} xLabel="Plate appearance" series={[{ name: name, color: "var(--mark)", points: rolling(per, m, 50).map((q) => ({ x: q.at, value: q.value, date: q.date })) }]} /> : null}</div>)}</div>
          {sides ? <><H>{sides.aLabel} and {sides.bLabel.toLowerCase()}</H><table className="num w-full text-right text-[11px] [&_td]:py-[2px]"><thead><tr className="border-b border-line-strong text-ink-2"><th className="text-left font-medium">Statistic</th><th className="font-medium">{sides.aLabel}</th><th className="font-medium">{sides.bLabel}</th><th className="font-medium">Change</th></tr></thead><tbody>{changes(sides).map((c) => <tr key={c.metric} className="border-b border-line"><td className="text-left">{METRICS[c.metric].name}</td><td>{fmtMetric(c.a)}</td><td>{fmtMetric(c.b)}</td><td className={c.clear && c.enough ? "font-semibold" : ""}>{fmtDiff(c.metric, c.diff)}</td></tr>)}</tbody></table><p className="mt-1 text-[10px] text-ink-3">Bold: larger than chance usually produces.</p></> : null}
          <H>Auto-Scout findings</H>
          {items.length ? <ul className="num space-y-1.5">{items.map((f) => <li key={f.id}><strong className="font-semibold">{f.headline}.</strong> {((f.value.num / f.value.den) * 100).toFixed(1)}% ({f.value.num}/{f.value.den}) against {((f.comparison.num / f.comparison.den) * 100).toFixed(1)}% ({f.comparison.num}/{f.comparison.den}) for {f.comparison.label}. {f.evidence} evidence. <span className="text-ink-3">Review: </span>{f.review}</li>)}</ul> : <p className="text-ink-2">Nothing beyond chance.</p>}
        </div>
      </Page>
    </>
  );
}
