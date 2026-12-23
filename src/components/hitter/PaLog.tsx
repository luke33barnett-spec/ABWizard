"use client";

import { useState } from "react";
import { useMine, type PanelProps } from "@/components/hitter/common";
import { ResultTag, useInspector } from "@/components/providers/InspectorProvider";
import { Button, ErrorNote, Section, Select, Skeleton } from "@/components/ui";
import { useQuery } from "@/hooks/useQuery";
import { COUNTS, displayName, fmtDate, RESULT_LABEL } from "@/lib/baseball";

interface R { pa_uid: string; d: string; inning: number; top_bottom: string | null; pitcher_name: string | null; hand: string | null; r: string; n: number; ev: number | null; seq: string; final_count: string | null }
const RES = ["Single", "Double", "Triple", "HomeRun", "Walk", "HitByPitch", "Strikeout", "Out", "SacFly", "SacBunt", "Error", "FieldersChoice", "Incomplete"];
const PAGE = 60;
export function PaLog({ hitter }: PanelProps) {
  const mine = useMine(hitter);
  const { openPa } = useInspector();
  const [res, setRes] = useState("ALL");
  const [count, setCount] = useState("ALL");
  const [order, setOrder] = useState<"new" | "old" | "long">("new");
  const [n, setN] = useState(PAGE);
  const cond = [res === "ALL" ? null : res === "hit" ? "pa_is_hit" : res === "looking" ? "pa_is_k_looking" : `pa_result = '${res}'`, count === "ALL" ? null : `pa_uid IN (SELECT pa_uid FROM enriched_pitches WHERE count_str = '${count}')`].filter(Boolean).join(" AND ") || "TRUE";
  const q = useQuery<R>(`SELECT pa_uid, CAST(any_value(game_date) AS VARCHAR) AS d, any_value(inning) AS inning, any_value(top_bottom) AS top_bottom, any_value(pitcher_name) AS pitcher_name, any_value(pitcher_throws) AS hand, any_value(pa_result) AS r, any_value(pa_pitch_count) AS n, max(exit_speed) FILTER (WHERE is_in_play) AS ev, max(count_str) FILTER (WHERE is_pa_terminal_pitch) AS final_count,
    string_agg(coalesce(pitch_type, '?') || CASE pitch_call WHEN 'StrikeCalled' THEN ' called' WHEN 'StrikeSwinging' THEN ' miss' WHEN 'FoulBall' THEN ' foul' WHEN 'InPlay' THEN ' in play' ELSE ' ball' END, ' → ' ORDER BY pa_pitch_seq) AS seq
    FROM enriched_pitches WHERE pa_uid IN (SELECT pa_uid FROM enriched_pitches WHERE ${mine} AND ${cond}) GROUP BY pa_uid ORDER BY ${order === "long" ? "n DESC, " : ""}any_value(game_date) ${order === "old" ? "ASC" : "DESC"}, any_value(game_id), any_value(inning) ${order === "old" ? "ASC" : "DESC"}, any_value(pa_of_inning) DESC LIMIT 2000`);
  return (
    <Section flush title="Plate appearances" sub={q.data ? `${q.data.length.toLocaleString()} shown${q.data.length === 2000 ? " (most recent 2,000)" : ""}` : undefined} actions={<>
      <Select label="Result" value={res} onChange={(v) => { setRes(v); setN(PAGE); }} options={[{ value: "ALL", label: "All results" }, { value: "hit", label: "Hits" }, { value: "looking", label: "Struck out looking" }, ...RES.map((r) => ({ value: r, label: RESULT_LABEL[r] ?? r, group: "Result" }))]} />
      <Select label="Count reached" value={count} onChange={(v) => { setCount(v); setN(PAGE); }} options={[{ value: "ALL", label: "Any count" }, ...COUNTS.map((c) => ({ value: c as string, label: `Reached ${c}` }))]} />
      <Select label="Order" value={order} onChange={setOrder} options={[{ value: "new", label: "Newest first" }, { value: "old", label: "Oldest first" }, { value: "long", label: "Most pitches" }]} /></>}>
      {q.error ? <ErrorNote error={q.error} retry={q.retry} /> : !q.data ? <Skeleton className="m-5 h-96" /> : (
        <><div className="overflow-x-auto border-t border-line"><table className="tbl"><thead><tr><th scope="col">Date</th><th>Inning</th><th className="l">Pitcher</th><th className="l">Result</th><th>Last count</th><th>Pitches</th><th>Exit velo</th><th className="l">Sequence</th></tr></thead><tbody>
          {q.data.slice(0, n).map((r) => <tr key={r.pa_uid} className="cursor-pointer" onClick={() => openPa(r.pa_uid)}><td><button type="button" className="hover:underline">{fmtDate(r.d)}</button></td><td>{r.top_bottom?.[0] ?? ""}{Number(r.inning)}</td><td className="l">{displayName(r.pitcher_name)} ({r.hand ?? "?"}HP)</td><td className="l"><ResultTag result={r.r} /></td><td>{r.final_count ?? "—"}</td><td>{Number(r.n)}</td><td>{r.ev ? Number(r.ev).toFixed(1) : ""}</td><td className="l max-w-[560px] truncate text-ink-2" title={r.seq}>{r.seq}</td></tr>)}
        </tbody></table></div>{q.data.length > n ? <div className="p-4"><Button onClick={() => setN((x) => x + 200)}>Show more</Button></div> : null}</>
      )}
    </Section>
  );
}
