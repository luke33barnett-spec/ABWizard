"use client";

import { useMemo, useRef, useState } from "react";
import { bucketRows, familyRows, handRows, SplitTable, useDrill, useMine, zoneRows, type PanelProps } from "@/components/hitter/common";
import { useInspector } from "@/components/providers/InspectorProvider";
import { ErrorNote, Section, Segmented, Skeleton } from "@/components/ui";
import { Diff, Term } from "@/components/ui/metric";
import { PngButton } from "@/components/viz/png";
import { PitchLegend, POINT_COLS, StrikeZonePlot, type PitchPoint } from "@/components/viz/StrikeZone";
import { useQuery, useSplits } from "@/hooks/useQuery";
import { matesOf, mixAdjusted } from "@/lib/profile";
import { fmtMetric, fmtValue, METRICS, readMetric, type MetricId } from "@/lib/stats/registry";

const ZM: MetricId[] = ["pitches", "swing", "take", "whiff", "contact", "hard_hit"];
const DM: MetricId[] = ["swing", "heart_swing", "zone_swing", "chase", "decision_diff"];
const ADJ: MetricId[] = ["swing", "heart_swing", "chase", "whiff"];
type By = "bucket" | "family" | "hand";
const BY: Record<By, { sql: string; rows: typeof bucketRows; head: string }> = {
  bucket: { sql: "count_bucket", rows: bucketRows, head: "Count" },
  family: { sql: "pitch_group", rows: familyRows, head: "Pitch" },
  hand: { sql: "pitcher_throws", rows: handRows, head: "Pitcher" },
};

export function FourPart({ hitter }: { hitter: string }) {
  const mine = useMine(hitter);
  const drill = useDrill(hitter);
  const q = useQuery(`SELECT two_strikes AS k2, count(*) FILTER (WHERE attack_zone = 'Heart' AND is_swing) AS hs, count(*) FILTER (WHERE attack_zone = 'Heart' AND is_take) AS ht, count(*) FILTER (WHERE in_zone = FALSE AND is_swing) AS os, count(*) FILTER (WHERE in_zone = FALSE AND is_take) AS ot FROM enriched_pitches WHERE ${mine} AND is_decision AND has_loc GROUP BY 1`);
  if (!q.data) return <Skeleton className="h-40" />;
  const sum = (k: string, two?: boolean) => q.data!.filter((r) => two === undefined || r.k2 === two).reduce((s, r) => s + Number(r[k]), 0);
  const parts = [
    { k: "hs", of: "ht", label: "Heart, swung", note: "Attacked a hittable pitch", cond: "attack_zone = 'Heart' AND is_swing" },
    { k: "ht", of: "hs", label: "Heart, took", note: "Let a hittable pitch go", cond: "attack_zone = 'Heart' AND is_take" },
    { k: "os", of: "ot", label: "Outside, swung", note: "Expanded the zone", cond: "in_zone = FALSE AND is_swing" },
    { k: "ot", of: "os", label: "Outside, took", note: "Left a ball alone", cond: "in_zone = FALSE AND is_take" },
  ];
  return (
    <div>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-4">
        {parts.map((p) => {
          const n = sum(p.k), d = n + sum(p.of), n1 = sum(p.k, false), d1 = n1 + sum(p.of, false), n2 = sum(p.k, true), d2 = n2 + sum(p.of, true);
          const pc = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "—");
          return (
            <li key={p.k}><button type="button" onClick={() => drill(null, p.cond, p.label)} className="w-full text-left hover:underline"><span className="block text-sm font-medium">{p.label}</span><span className="num block text-[28px] font-semibold leading-9">{pc(n, d)}</span></button>
              <p className="num text-sm text-ink-2">{n}/{d}. {p.note}.</p>
              <p className="num text-[13px] text-ink-3">Under two strikes {pc(n1, d1)} ({n1}/{d1})<br />With two strikes {pc(n2, d2)} ({n2}/{d2})</p></li>
          );
        })}
      </ul>
      <p className="max-w-[85ch] pt-3 text-sm text-ink-2">Not every take in the heart is a mistake, and not every swing outside is wrong. Taking early in the count can be a plan, and hitters protect with two strikes, so the two are shown apart. The edge of the zone (outside the heart, inside the strike zone) is not counted in either pair.</p>
    </div>
  );
}

export function Discipline({ hitter, roster }: PanelProps) {
  const mine = useMine(hitter);
  const { openPa } = useInspector();
  const [by, setBy] = useState<By>("bucket");
  const [show, setShow] = useState<"both" | "takes" | "chases">("both");
  const [two, setTwo] = useState<"all" | "early" | "two">("all");
  const box = useRef<HTMLDivElement>(null);
  const zones = useSplits(hitter, { z: "attack_zone" }, ZM);
  const split = useSplits(hitter, { d: BY[by].sql }, DM);
  const counts = useSplits(hitter, { c: "count_str" }, ADJ);
  const T = "(attack_zone = 'Heart' AND is_take)", C = "(in_zone = FALSE AND is_swing)";
  const pts = useQuery<PitchPoint>(`SELECT ${POINT_COLS} FROM enriched_pitches WHERE ${mine} AND ${show === "both" ? `(${T} OR ${C})` : show === "takes" ? T : C}${two === "all" ? "" : two === "two" ? " AND two_strikes" : " AND NOT two_strikes"} ORDER BY game_date DESC LIMIT 1500`);
  const me = roster.find((r) => r.batter_name === hitter);
  const dd = readMetric(me, "decision_diff");
  const tm = readMetric(useMemo(() => matesOf(roster, hitter, ["decision_diff"]), [roster, hitter]), "decision_diff");
  const side = me?.side === "S" ? null : me?.side;
  return (
    <div className="space-y-5">
      <Section title="Swing decisions"><FourPart hitter={hitter} /></Section>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,440px)_minmax(0,1fr)]">
        <Section title="Takes to hit, swings to leave" sub="Heart pitches he took and out-of-zone pitches he swung at" actions={<PngButton target={box} title="Swing decisions" />}>
          <div className="mb-3 flex flex-wrap gap-2">
            <Segmented label="Pitches" value={show} onChange={setShow} options={[{ value: "both", label: "Both" }, { value: "takes", label: "Heart takes" }, { value: "chases", label: "Chases" }]} />
            <Segmented label="Strikes" value={two} onChange={setTwo} options={[{ value: "all", label: "All" }, { value: "early", label: "Under 2 strikes" }, { value: "two", label: "2 strikes" }]} />
          </div>
          <div ref={box}>{pts.data ? <StrikeZonePlot pitches={pts.data} side={side} onPitch={(p) => openPa(p.pa_uid)} title="Swing decisions" /> : <Skeleton className="h-96" />}</div>
          <PitchLegend className="mt-2" /><p className="pt-1 text-[13px] text-ink-3">Catcher’s view. {pts.data?.length ?? 0} pitches. Select one to see the plate appearance.</p>
        </Section>
        <div className="space-y-5">
          <Section title="By zone">{zones.error ? <ErrorNote error={zones.error} /> : zones.splits ? <SplitTable hitter={hitter} splits={zones.splits} rows={zoneRows} metrics={ZM} head="Zone" /> : <Skeleton className="h-56" />}</Section>
          <Section title="Decision differential" sub="Heart-zone swing rate minus chase rate, in percentage points">
            <p className="num text-[28px] font-semibold leading-9">{fmtValue("decision_diff", dd.value)}<span className="text-base font-normal text-ink-2"> · teammates {fmtValue("decision_diff", tm.value)}</span></p>
            <p className="num text-sm text-ink-2">{dd.parts?.map((p) => `${METRICS[p.id].name} ${fmtMetric(p)}`).join(" · ")}</p>
            <p className="max-w-[75ch] pt-1 text-sm text-ink-2">A larger number means a clearer separation between pitches in the heart and pitches off the plate. It is a description, not a run-value model.</p>
          </Section>
        </div>
      </div>
      <Section title="Where his decisions change" actions={<Segmented label="Split by" value={by} onChange={setBy} options={[{ value: "bucket", label: "Count" }, { value: "family", label: "Pitch" }, { value: "hand", label: "Pitcher hand" }]} />}>
        {split.splits ? <SplitTable hitter={hitter} splits={split.splits} rows={BY[by].rows} metrics={DM} head={BY[by].head} /> : <Skeleton className="h-56" />}
      </Section>
      <Section title="Adjusted for count" sub="Teammates’ rates re-weighted to the counts he has hit in, so being ahead or behind more often does not decide the comparison">
        {counts.splits ? (
          <div className="overflow-x-auto"><table className="tbl"><thead><tr><th scope="col">Metric</th><th>Hitter</th><th>Teammates, same counts</th><th>Gap</th><th>Chances matched</th></tr></thead><tbody>
            {ADJ.map((m) => { const a = mixAdjusted(counts.splits!.values(), m); return <tr key={m}><td><Term id={m} full /></td>{a ? <><td>{fmtValue(m, a.value)}</td><td>{fmtValue(m, a.expected)}</td><td><Diff id={m} diff={a.value - a.expected} /></td><td>{Math.round(a.coverage * 100)}% of {Math.round(a.den / a.coverage)}</td></> : <td colSpan={4} className="text-ink-3">Not enough teammate pitches in the same counts</td>}</tr>; })}
          </tbody></table></div>
        ) : <Skeleton className="h-40" />}
      </Section>
    </div>
  );
}
