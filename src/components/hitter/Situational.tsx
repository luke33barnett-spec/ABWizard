"use client";

import { familyRows, handRows, SplitTable, type PanelProps, type SplitRow } from "@/components/hitter/common";
import { useData } from "@/components/providers/DataProvider";
import { Section, Skeleton } from "@/components/ui";
import { useSplits } from "@/hooks/useQuery";
import type { MetricId } from "@/lib/stats/registry";

const M: MetricId[] = ["pa", "ops", "k", "bb", "swing", "chase", "whiff", "hard_hit"];
const row = (key: string, label: string, cond: string): SplitRow => ({ key, label, cond, title: label });
const T: { title: string; sub?: string; dim: string; rows: SplitRow[]; note?: string }[] = [
  { title: "Pitcher hand", dim: "pitcher_throws", rows: handRows },
  { title: "Runners", dim: "CASE WHEN risp THEN 'risp' WHEN base_state = '---' THEN 'empty' WHEN base_state IS NOT NULL THEN 'on1' END", rows: [row("empty", "Bases empty", "base_state = '---'"), row("on1", "Runner on first only", "base_state IS NOT NULL AND base_state <> '---' AND NOT risp"), row("risp", "Scoring position", "risp")], note: "No runner information in these files. TrackMan exports leave it out; TruMedia exports usually have it." },
  { title: "Outs", dim: "CAST(outs AS VARCHAR)", rows: ["0", "1", "2"].map((o) => row(o, `${o} out${o === "1" ? "" : "s"}`, `outs = ${o}`)) },
  { title: "Times facing the pitcher", sub: "In the same game", dim: "CASE WHEN times_faced >= 3 THEN '3' ELSE CAST(times_faced AS VARCHAR) END", rows: [row("1", "First time", "times_faced = 1"), row("2", "Second time", "times_faced = 2"), row("3", "Third or later", "times_faced >= 3")] },
  { title: "Inning", dim: "CASE WHEN inning <= 3 THEN 'a' WHEN inning <= 6 THEN 'b' WHEN inning > 6 THEN 'c' END", rows: [row("a", "1 to 3", "inning <= 3"), row("b", "4 to 6", "inning BETWEEN 4 AND 6"), row("c", "7 and later", "inning > 6")] },
];
const HM: MetricId[] = ["pitches", "swing", "chase", "whiff", "hard_hit", "avg_contact"];

export function Situational({ hitter }: PanelProps) {
  const both = useSplits(hitter, { h: "pitcher_throws", g: "pitch_group" }, HM);
  const rows = handRows.flatMap((h) => familyRows.map((g) => ({ key: `${h.key}|${g.key}`, label: `${g.label} ${h.label}`, title: `${g.title} ${h.title}`, cond: `${h.cond} AND ${g.cond}` })));
  return (
    <div className="space-y-5">
      {T.map((t) => <Block key={t.title} hitter={hitter} t={t} />)}
      <Section title="Pitcher hand and pitch">{both.splits ? <SplitTable hitter={hitter} splits={both.splits} rows={rows} metrics={HM} head="Pitch" /> : <Skeleton />}</Section>
    </div>
  );
}
function Block({ hitter, t }: { hitter: string; t: (typeof T)[number] }) {
  const { where } = useData();
  const s = useSplits(hitter, { d: t.dim }, M, undefined, where);
  return <Section title={t.title} sub={t.sub}>{s.splits ? t.rows.some((r) => s.splits!.get(r.key)?.me) || !t.note ? <SplitTable hitter={hitter} splits={s.splits} rows={t.rows} metrics={M} head={t.title} /> : <p className="text-ink-2">{t.note}</p> : <Skeleton />}</Section>;
}
