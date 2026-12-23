"use client";

import { useCallback, type ReactNode } from "react";
import { useData } from "@/components/providers/DataProvider";
import { useInspector } from "@/components/providers/InspectorProvider";
import { Diff, gap, Term, Val } from "@/components/ui/metric";
import { displayName, PITCH_TYPE_NAME, PITCH_TYPES } from "@/lib/baseball";
import type { RosterRow, Split } from "@/lib/profile";
import { sqlStr } from "@/lib/stats/filters";
import { fmtMetric, METRICS, readMetric, type MetricId } from "@/lib/stats/registry";

export interface PanelProps {
  hitter: string;
  roster: RosterRow[];
}
/** The hitter's pitches under the active filters. */
export const useMine = (hitter: string) => `${useData().where} AND batter_name = ${sqlStr(hitter)}`;

/** Opens the pitches behind a number: the metric's denominator, with its numerator highlighted. */
export function useDrill(hitter: string) {
  const { openSet } = useInspector();
  const mine = useMine(hitter);
  return useCallback((metric: MetricId | null, cond: string, title: string) => {
    const m = metric && METRICS[metric].kind !== "composite" ? METRICS[metric] : null;
    openSet({ title: `${displayName(hitter)}: ${title}`, sub: m?.name, where: `${mine} AND (${cond})${m ? ` AND (${m.den})` : ""}`, highlight: m?.kind === "rate" ? m.num : undefined, metric: m ? metric! : undefined });
  }, [openSet, mine, hitter]);
}

export interface SplitRow { key: string; label: ReactNode; cond: string; title: string }
export const pitchTypeRows: SplitRow[] = PITCH_TYPES.map((t) => ({ key: t, label: PITCH_TYPE_NAME[t], cond: `pitch_type = '${t}'`, title: PITCH_TYPE_NAME[t] }));
export const familyRows: SplitRow[] = ["Fastball", "Breaking", "Offspeed"].map((g) => ({ key: g, label: g === "Fastball" ? "Fastballs" : g === "Breaking" ? "Breaking balls" : "Offspeed", cond: `pitch_group = '${g}'`, title: g }));
export const bucketRows: SplitRow[] = [["First Pitch", "First pitch"], ["Hitter Ahead", "Ahead"], ["Even", "Even"], ["Pitcher Ahead", "Behind"], ["Full", "Full count"]].map(([k, l]) => ({ key: k, label: l, cond: `count_bucket = '${k}'`, title: l }));
export const handRows: SplitRow[] = [["R", "vs RHP"], ["L", "vs LHP"]].map(([k, l]) => ({ key: k, label: l, cond: `pitcher_throws = '${k}'`, title: l }));
export const zoneRows: SplitRow[] = ["Heart", "Shadow", "Chase", "Waste"].map((z) => ({ key: z, label: z, cond: `attack_zone = '${z}'`, title: `${z} zone` }));

/** One row per situation, one column per metric, with the gap to teammates in the same situation. */
export function SplitTable({ splits, rows, metrics, hitter, head, sortBy }: { splits: Map<string, Split>; rows: SplitRow[]; metrics: MetricId[]; hitter: string; head: string; sortBy?: MetricId }) {
  const drill = useDrill(hitter);
  let list = rows.filter((r) => splits.get(r.key)?.me);
  if (sortBy) list = [...list].sort((a, b) => readMetric(splits.get(b.key)!.me, sortBy).den - readMetric(splits.get(a.key)!.me, sortBy).den);
  if (!list.length) return <p className="text-ink-2">No pitches in these situations with the current filters.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="tbl pin">
        <thead><tr><th scope="col">{head}</th>{metrics.map((m) => <th key={m} scope="col"><Term id={m} /></th>)}</tr></thead>
        <tbody>{list.map((r) => {
          const s = splits.get(r.key)!;
          return (
            <tr key={r.key}><td className="font-medium">{r.label}</td>{metrics.map((m) => {
              const v = readMetric(s.me, m), t = readMetric(s.mates, m);
              const rate = METRICS[m].kind !== "count";
              return <td key={m}>{v.value === null ? "—" : <button type="button" onClick={() => drill(m, r.cond, r.title)} className="text-right hover:underline" title={`Teammates: ${fmtMetric(t)}. Select to see the pitches.`}><Val v={v} stack />{rate ? <span className="block text-[12px] leading-tight"><Diff id={m} diff={v.den && t.den ? gap(v, t) : null} /></span> : null}</button>}</td>;
            })}</tr>
          );
        })}</tbody>
      </table>
      <p className="pt-2 text-[13px] text-ink-3">Each value shows its fraction and the gap to teammates in the same spot. ▲ better for the hitter, ▼ worse. Select a value to see the pitches.</p>
    </div>
  );
}
