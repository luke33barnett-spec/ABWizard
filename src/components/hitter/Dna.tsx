"use client";

import { useMemo } from "react";
import { useData } from "@/components/providers/DataProvider";
import { Pop, Tag } from "@/components/ui";
import { Definition } from "@/components/ui/metric";
import { PercentileBar } from "@/components/viz/Charts";
import { useQuery } from "@/hooks/useQuery";
import { describeHitter, DNA_BARS, percentile, traitSql } from "@/lib/dna";
import { matesOf, type RosterRow } from "@/lib/profile";
import { fmtSample, fmtValue, METRICS, readMetric } from "@/lib/stats/registry";


export function DnaBars({ hitter, roster, dense }: { hitter: string; roster: RosterRow[]; dense?: boolean }) {
  const { filters } = useData();
  const rows = useMemo(() => {
    const mates = matesOf(roster, hitter, DNA_BARS.map((b) => b.metric));
    return DNA_BARS.map((b) => ({ ...b, p: percentile(roster, hitter, b.metric, filters.minPA), t: readMetric(mates, b.metric) }));
  }, [roster, hitter, filters.minPA]);
  const groups = rows.filter((r) => r.p.pct !== null).map((r) => r.p.group);
  return (
    <div>
      <div className={`num grid grid-cols-[minmax(110px,170px)_1fr_40px] items-end gap-x-3 pb-1 text-[12px] text-ink-3 ${dense ? "" : "sm:grid-cols-[170px_1fr_40px_130px_90px]"}`} aria-hidden>
        <span /><span className="flex justify-between"><span>0</span><span>50</span><span>100</span></span><span className="text-right">Pctl</span>{dense ? null : <><span className="hidden text-right sm:block">Actual</span><span className="hidden text-right sm:block">Teammates</span></>}
      </div>
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.metric} className={`num grid grid-cols-[minmax(110px,170px)_1fr_40px] items-center gap-x-3 text-sm ${dense ? "" : "sm:grid-cols-[170px_1fr_40px_130px_90px]"}`}>
            <Pop trigger={<button type="button" className="truncate text-left underline decoration-line-strong decoration-dotted underline-offset-4">{r.label}</button>}><Definition id={r.metric} /></Pop>
            {r.p.pct === null ? <span className="text-[13px] text-ink-3">{r.p.reason}</span> : <PercentileBar pct={r.p.pct} />}
            <span className="text-right text-base font-semibold">{r.p.pct === null ? "—" : Math.round(r.p.pct)}</span>
            <span className={`whitespace-nowrap ${dense ? "hidden" : "col-span-3 sm:col-span-1 sm:text-right"}`}>{fmtValue(r.metric, r.p.value.value)} <span className="text-[12px] text-ink-3">{METRICS[r.metric].kind === "mean" ? `(${r.p.value.den} BIP)` : fmtSample(r.p.value)}</span></span>
            <span className={`text-right text-ink-2 ${dense ? "hidden" : "hidden sm:block"}`}>{fmtValue(r.metric, r.t.value)}</span>
          </li>
        ))}
      </ul>
      <p className="pt-3 text-[13px] text-ink-3">
        Percentile among eligible hitters in the imported data, not NCAA or SEC. {groups.length ? `Group size ${Math.min(...groups) === Math.max(...groups) ? groups[0] : `${Math.min(...groups)} to ${Math.max(...groups)}`} hitters with ${filters.minPA}+ PA.` : ""} 100 is best for the hitter; for heart-zone aggression, 100 is most aggressive.
      </p>
    </div>
  );
}

export function useTraits(hitter: string, roster: RosterRow[]) {
  const { where, filters } = useData();
  const q = useQuery(traitSql(where));
  return useMemo(() => (q.data ? describeHitter(roster, q.data, hitter, filters.minPA) : null), [q.data, roster, hitter, filters.minPA]);
}
export function Traits({ hitter, roster }: { hitter: string; roster: RosterRow[] }) {
  const traits = useTraits(hitter, roster);
  if (!traits) return <div className="h-7" />;
  if (!traits.length) return <p className="text-sm text-ink-3">No descriptor applies: he sits in the middle of the group, or the sample is too small.</p>;
  return (
    <ul className="flex flex-wrap gap-2">
      {traits.map((t) => (
        <li key={t.id}><Pop trigger={<button type="button"><Tag tone={t.tone === "strength" ? "good" : t.tone === "concern" ? "bad" : "neutral"}>{t.label}</Tag></button>}>
          <p className="font-medium">{t.label}</p><p className="mt-1 text-ink-3">Applied because:</p><ul className="list-disc space-y-1 pl-4">{t.criteria.map((c) => <li key={c}>{c}</li>)}</ul>
        </Pop></li>
      ))}
    </ul>
  );
}
