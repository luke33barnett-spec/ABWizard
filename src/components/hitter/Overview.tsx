"use client";

import Link from "next/link";
import { useMemo } from "react";
import { DnaBars } from "@/components/hitter/Dna";
import { pitchTypeRows, SplitTable, useDrill, type PanelProps } from "@/components/hitter/common";
import { useData } from "@/components/providers/DataProvider";
import { useScan } from "@/components/providers/ScanProvider";
import { FindingRow } from "@/components/scout/Finding";
import { ErrorNote, Section, Skeleton } from "@/components/ui";
import { CountMatrix } from "@/components/viz/Counts";
import { useSplits } from "@/hooks/useQuery";
import { displayName, hitterHref } from "@/lib/baseball";
import { similarHitters } from "@/lib/dna";
import { METRICS, type MetricId } from "@/lib/stats/registry";

const CM: MetricId[] = ["swing"];
const PT: MetricId[] = ["pitches", "swing", "chase", "whiff", "hard_hit", "avg_contact"];

export function Overview({ hitter, roster, go }: PanelProps & { go: (v: string) => void }) {
  const { filters } = useData();
  const counts = useSplits(hitter, { c: "count_str" }, CM);
  const types = useSplits(hitter, { t: "pitch_type" }, PT);
  const { result, running } = useScan(true);
  const drill = useDrill(hitter);
  const sim = useMemo(() => similarHitters(roster, hitter, filters.minPA), [roster, hitter, filters.minPA]);
  const top = result?.findings.filter((f) => f.hitter === hitter).slice(0, 4) ?? [];
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Section title="Hitter DNA" sub="Where he ranks on this roster"><DnaBars hitter={hitter} roster={roster} /></Section>
      <Section title="Swing rate by count" sub="Color shows the gap to teammates in the same count" actions={<button type="button" className="text-sm text-accent hover:underline" onClick={() => go("counts")}>Open counts</button>}>
        {counts.error ? <ErrorNote error={counts.error} retry={counts.retry} /> : counts.splits ? <CountMatrix splits={counts.splits} metric="swing" mode="diff" minN={filters.minN} onPick={(c) => drill("swing", `count_str = '${c}'`, `${c} counts`)} /> : <Skeleton className="h-80" />}
        <p className="pt-3 text-[13px] text-ink-3">Percentage points above or below teammates. Amber: swings more. Blue: swings less. Dashed: under {filters.minN} pitches.</p>
      </Section>
      <Section className="xl:col-span-2" title="By pitch type">{types.splits ? <SplitTable hitter={hitter} splits={types.splits} rows={pitchTypeRows} metrics={PT} head="Pitch" sortBy="pitches" /> : <Skeleton className="h-56" />}</Section>
      <Section title="Top Auto-Scout findings" actions={<button type="button" className="text-sm text-accent hover:underline" onClick={() => go("scout")}>All findings</button>}>
        {top.length ? <ul className="divide-y divide-line">{top.map((f) => <FindingRow key={f.id} f={f} />)}</ul> : <p className="text-ink-2">{running || !result ? "Scanning every count, pitch and sequence…" : "The scan found nothing about him that stands out beyond chance."}</p>}
      </Section>
      <Section title="Similar approach" sub="Closest profiles on this roster. A description, not a forecast.">
        {sim.reason ? <p className="text-ink-2">{sim.reason}</p> : (
          <ul className="divide-y divide-line">{sim.list.slice(0, 3).map((s) => (
            <li key={s.hitter} className="py-2.5"><p className="flex justify-between gap-3"><Link href={hitterHref(s.hitter)} className="font-medium hover:underline">{displayName(s.hitter)}</Link><Link className="text-sm text-accent hover:underline" href={`/compare?h=${encodeURIComponent(hitter)}&h=${encodeURIComponent(s.hitter)}`}>Compare</Link></p>
              <p className="text-sm text-ink-2">Alike in {s.alike.map((m) => METRICS[m].name.toLowerCase()).join(", ")}. Differ most in {s.different.map((m) => METRICS[m].name.toLowerCase()).join(" and ")}. <span className="num text-ink-3">Distance {s.distance.toFixed(2)} SD</span></p></li>))}</ul>
        )}
      </Section>
    </div>
  );
}
