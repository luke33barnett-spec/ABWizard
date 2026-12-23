"use client";

import { useCallback, useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import { familyRows, useDrill, type PanelProps } from "@/components/hitter/common";
import { useData } from "@/components/providers/DataProvider";
import { ResultTag, useInspector } from "@/components/providers/InspectorProvider";
import { Button, ErrorNote, inputCls, Section, Segmented, Select, Skeleton } from "@/components/ui";
import { Diff, gap, Term, Val } from "@/components/ui/metric";
import { H, sx, sy, W, ZoneFrame } from "@/components/viz/StrikeZone";
import { useQuery, useSplits } from "@/hooks/useQuery";
import { useTask } from "@/hooks/useTask";
import { displayName, PITCH_TYPE_NAME, PITCH_TYPES } from "@/lib/baseball";
import { diffFill, GROUP_COLOR } from "@/lib/color";
import { analyzeSequence, commonSequencesSql, scopeOnly, seqMetric, SEQ_METRICS } from "@/lib/sequence";
import { Binder, describeFilter, mergeFilters, sqlStr, type PitchFilter } from "@/lib/stats/filters";
import { enough, fmtValue, METRICS, readMetric, type MetricId } from "@/lib/stats/registry";

const TM: MetricId[] = ["pitches", "swing", "chase", "whiff", "freeze", "hard_hit"];
const RATE = ["whiff", "chase", "swing", "freeze", "hard_hit"] as const;

export function Sequences({ hitter }: PanelProps) {
  const { filter, filters } = useData();
  const [m, setM] = useState<MetricId>("whiff");
  const [len, setLen] = useState<"2" | "3">("2");
  const fam = useSplits(hitter, { p: "prev_pitch_group", g: "pitch_group" }, TM);
  const base = useSplits(hitter, { g: "pitch_group" }, TM, "prev_pitch_group IS NOT NULL");
  const drill = useDrill(hitter);
  const list = useQuery(useMemo(() => commonSequencesSql(mergeFilters(filter, { batters: [hitter] }), len === "2" ? 2 : 3, TM, new Binder(true), 5), [filter, hitter, len]));
  const rows = list.data ? [...list.data].filter((r) => readMetric(r, m).den >= filters.minN).sort((a, b) => readMetric(b, m).value! - readMetric(a, m).value!) : null;
  return (
    <div className="space-y-5">
      <Explorer hitter={hitter} />
      <Section title="Previous pitch, next pitch" sub="How the pitch just before changes what he does with this one" actions={<Select label="Statistic" value={m} onChange={setM} options={RATE.map((r) => ({ value: r as MetricId, label: METRICS[r].name }))} />}>
        {fam.splits && base.splits ? (
          <div className="overflow-x-auto"><table className="tbl"><thead><tr><th scope="col">Right after</th>{familyRows.map((g) => <th key={g.key} scope="col">{g.label}</th>)}</tr></thead><tbody>
            {familyRows.map((p) => <tr key={p.key}><td className="font-medium">{p.title === "Offspeed" ? "Offspeed" : p.label}</td>{familyRows.map((g) => { const v = readMetric(fam.splits!.get(`${p.key}|${g.key}`)?.me, m), b = readMetric(base.splits!.get(g.key)?.me, m), d = gap(v, b); return <td key={g.key} style={enough(v, filters.minN) ? { background: diffFill(m, d === null ? null : d * 0.8) } : undefined}>{v.value === null ? "—" : <button type="button" className="text-right hover:underline" onClick={() => drill(m, `prev_pitch_group = '${p.key}' AND ${g.cond}`, `${g.title} after ${p.title.toLowerCase()}`)}><Val v={v} stack /><span className="block text-[12px]"><Diff id={m} diff={d} /></span></button>}</td>; })}</tr>)}
          </tbody></table><p className="pt-2 text-[13px] text-ink-3">Gap and color are against his own rate on that kind of pitch after any previous pitch. First pitches are left out.</p></div>
        ) : <Skeleton />}
      </Section>
      <Section title="Sequences he has seen" sub={`By pitch type, at least 5 times, ranked by ${METRICS[m].name.toLowerCase()} on the last pitch`} actions={<Segmented label="Length" value={len} onChange={setLen} options={[{ value: "2", label: "2 pitches" }, { value: "3", label: "3 pitches" }]} />}>
        {list.error ? <ErrorNote error={list.error} /> : rows ? rows.length ? (
          <div className="max-h-[440px] overflow-auto"><table className="tbl pin"><thead><tr><th scope="col">Sequence</th>{TM.map((x) => <th key={x}><Term id={x} /></th>)}</tr></thead><tbody>{rows.slice(0, 40).map((r) => {
            const t = String(r.seq).split(" → ");
            return <tr key={String(r.seq)}><td><button type="button" className="font-medium hover:underline" onClick={() => drill(m, seqCond(t), t.map((x) => PITCH_TYPE_NAME[x]).join(" → "))}>{t.map((x) => PITCH_TYPE_NAME[x] ?? x).join(" → ")}</button></td>{TM.map((x) => <td key={x}><Val v={readMetric(r, x)} /></td>)}</tr>;
          })}</tbody></table></div>
        ) : <p className="text-ink-2">No sequence has {filters.minN} chances on this statistic. Lower the minimum under More, or widen the dates.</p> : <Skeleton />}
      </Section>
    </div>
  );
}
function seqCond(t: string[]): string {
  const last = `pitch_type = ${sqlStr(t[t.length - 1])} AND prev_pitch_type = ${sqlStr(t[t.length - 2])}`;
  if (t.length === 2) return last;
  return `${last} AND pitch_uid IN (SELECT a.pitch_uid FROM enriched_pitches a JOIN enriched_pitches b ON a.pa_uid = b.pa_uid AND a.pa_segment = b.pa_segment AND b.pa_pitch_seq = a.pa_pitch_seq - 2 WHERE b.pitch_type = ${sqlStr(t[0])})`;
}

interface Step { pitch: string; lo: string; hi: string; loc: string; count: string; act: string }
const S0: Step = { pitch: "ALL", lo: "", hi: "", loc: "ALL", count: "ALL", act: "ALL" };
const LOCS: [string, string][] = [["Up|", "Up"], ["Down|", "Down"], ["|In", "Inside"], ["|Away", "Away"], ["Up|In", "Up and in"], ["Up|Away", "Up and away"], ["Down|In", "Down and in"], ["Down|Away", "Down and away"], ["heart", "Heart of the plate"], ["in", "In the zone"], ["out", "Out of the zone"]];
const ACTS: [string, string][] = [["swing", "Swing"], ["take", "Take"], ["StrikeSwinging", "Swing and miss"], ["StrikeCalled", "Called strike"], ["FoulBall", "Foul"], ["BallCalled", "Ball"], ["InPlay", "In play"]];

function stepFilter(s: Step): PitchFilter {
  const f: PitchFilter = {};
  if (s.pitch.startsWith("G:")) f.pitchGroups = [s.pitch.slice(2) as never];
  else if (s.pitch !== "ALL") f.pitchTypes = [s.pitch as never];
  const v = (x: string) => (x && Number.isFinite(Number(x)) ? Number(x) : undefined);
  f.veloMin = v(s.lo);
  f.veloMax = v(s.hi);
  if (s.loc === "heart") f.attackZones = ["Heart"];
  else if (s.loc === "in" || s.loc === "out") f.inZone = s.loc === "in";
  else if (s.loc !== "ALL") { const [a, b] = s.loc.split("|"); if (a) f.vertical = [a as never]; if (b) f.horizontal = [b as never]; }
  if (s.count === "2K") f.twoStrikes = true;
  else if (s.count === "<2K") f.twoStrikes = false;
  else if (s.count !== "ALL") f.buckets = [s.count as never];
  if (s.act === "swing" || s.act === "take") f.swing = s.act === "swing";
  else if (s.act !== "ALL") f.calls = [s.act as never];
  return f;
}
const words = (s: Step) => describeFilter(stepFilter(s)).map((d) => d.label).join(", ") || "any pitch";

/** Two- and three-pitch builder. `hitter` null = every hitter in the filter bar. */
export function Explorer({ hitter, compact }: { hitter: string | null; compact?: boolean }) {
  const { filter, run, status } = useData();
  const { openSet } = useInspector();
  const [steps, setSteps] = useState<Step[]>([{ ...S0, pitch: "G:Fastball" }, { ...S0, pitch: "G:Breaking", loc: "Down|Away" }]);
  const [hand, setHand] = useState<"ALL" | "R" | "L">("ALL");
  const scope = useMemo(() => scopeOnly(mergeFilters(filter, hitter ? { batters: [hitter] } : {}, hand === "ALL" ? {} : { pitcherHand: hand })), [filter, hitter, hand]);
  const fs = useMemo(() => steps.map(stepFilter), [steps]);
  const task = useTask(useMemo(() => (status === "ready" ? () => analyzeSequence(run, fs, scope) : null), [run, fs, scope, status]));
  const r = task.data;
  const set = (i: number, p: Partial<Step>) => setSteps((s) => s.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const last = steps.length;
  const n = r ? readMetric(r.matched, "pitches").den : 0;
  const who = hitter ? displayName(hitter) : "Team";
  const see = useCallback(() => r && openSet({ title: `${who}: ${steps.map(words).join(" → ")}`, sub: "Highlighted plot shows the last pitch. Turn on Previous pitch for the pair.", where: `pitch_uid IN (${r.pitchUids.map(sqlStr).join(",") || "''"})` }), [r, openSet, who, steps]);
  const sep = r?.separation;
  const f = (v: number | null, d = 1, sign = true) => (v === null ? "Not in the files" : `${sign && v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(d)}`);
  return (
    <Section title="Sequence explorer" sub="Build a setup and a finish. Results are measured on the last pitch." actions={<Select label="Pitcher hand" value={hand} onChange={setHand} options={[{ value: "ALL", label: "RHP and LHP" }, { value: "R", label: "vs RHP" }, { value: "L", label: "vs LHP" }]} />}>
      <ol className="grid gap-3 lg:grid-cols-3">
        {steps.map((s, i) => (
          <li key={i} className="space-y-2 rounded-md bg-surface-2 p-3">
            <p className="flex items-center gap-2 font-medium"><span className="num grid size-6 place-items-center rounded-full bg-ink text-[13px] font-bold text-bg">{i + 1}</span>{i === last - 1 ? "Measured pitch" : "Setup pitch"}{i === 0 && last === 3 ? <Button size="sm" variant="ghost" className="ml-auto px-1.5" aria-label="Remove first pitch" onClick={() => setSteps((x) => x.slice(1))}><X /></Button> : null}</p>
            <div className="grid grid-cols-2 gap-2">
              <Select label={`Pitch ${i + 1} type`} value={s.pitch} onChange={(pitch) => set(i, { pitch })} options={[{ value: "ALL", label: "Any pitch" }, { value: "G:Fastball", label: "Fastball" }, { value: "G:Breaking", label: "Breaking ball" }, { value: "G:Offspeed", label: "Offspeed" }, ...PITCH_TYPES.map((t) => ({ value: t as string, label: PITCH_TYPE_NAME[t], group: "Types" }))]} />
              <Select label={`Pitch ${i + 1} location`} value={s.loc} onChange={(loc) => set(i, { loc })} options={[{ value: "ALL", label: "Any location" }, ...LOCS.map(([value, label]) => ({ value, label }))]} />
              <Select label={`Count before pitch ${i + 1}`} value={s.count} onChange={(count) => set(i, { count })} options={[{ value: "ALL", label: "Any count" }, { value: "2K", label: "Two strikes" }, { value: "<2K", label: "Under two strikes" }, { value: "First Pitch", label: "First pitch" }, { value: "Hitter Ahead", label: "Hitter ahead" }, { value: "Even", label: "Even" }, { value: "Pitcher Ahead", label: "Hitter behind" }, { value: "Full", label: "Full" }]} />
              {i < last - 1 ? <Select label={`Result of pitch ${i + 1}`} value={s.act} onChange={(act) => set(i, { act })} options={[{ value: "ALL", label: "Any result" }, ...ACTS.map(([value, label]) => ({ value, label }))]} /> : <span className="self-center text-[13px] text-ink-3">Result is measured</span>}
              <span className="col-span-2 flex items-center gap-2 text-sm text-ink-2"><input className={`${inputCls} num w-full`} inputMode="numeric" placeholder="Min mph" aria-label={`Pitch ${i + 1} minimum velocity`} value={s.lo} onChange={(e) => set(i, { lo: e.target.value })} />to<input className={`${inputCls} num w-full`} inputMode="numeric" placeholder="Max mph" aria-label={`Pitch ${i + 1} maximum velocity`} value={s.hi} onChange={(e) => set(i, { hi: e.target.value })} /></span>
            </div>
          </li>
        ))}
        {last === 2 ? <li className="grid place-items-center rounded-md border border-dashed border-line-strong p-3"><Button variant="ghost" onClick={() => setSteps((s) => [{ ...S0 }, ...s])}><Plus aria-hidden /> Add an earlier pitch</Button></li> : null}
      </ol>
      <div className="mt-5">
        {task.error ? <ErrorNote error={task.error} /> : !r ? <Skeleton className="h-72" /> : !n ? <p className="text-ink-2">This sequence never happened with these filters. Loosen a step or widen the dates.</p> : (
          <div className="grid gap-6 xl:grid-cols-[300px_minmax(0,1fr)]">
            <SequencePlot uids={r.pitchUids} k={last} hitter={hitter} />
            <div className="min-w-0 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3"><p className="num"><strong>{n.toLocaleString()}</strong> times in <strong>{r.pas.toLocaleString()}</strong> plate appearances{n < 15 ? <span className="text-warn"> · small sample</span> : null}</p><Button size="sm" onClick={see}>Matching pitches and PAs</Button></div>
              <div className="overflow-x-auto"><table className="tbl"><thead><tr><th scope="col">On pitch {last}</th><th>After this setup</th><th>Same pitch, other setups</th><th>Gap</th><th>Adjusted gap</th></tr></thead><tbody>
                {SEQ_METRICS.filter((m) => m !== "pitches").map((m) => { const x = seqMetric(r, m); return <tr key={m}><td><Term id={m} full /></td><td><Val v={x.seq} /></td><td><Val v={x.other} /></td><td><Diff id={m} diff={gap(x.seq, x.other)} /></td><td>{x.adjusted && x.seq.value !== null ? <span title={`Other setups re-weighted by ${x.adjusted.strata}; ${Math.round(x.adjusted.coverage * 100)}% of chances matched. Expected ${fmtValue(m, x.adjusted.value)}`}><Diff id={m} diff={x.seq.value - x.adjusted.value} /></span> : <span className="text-ink-3">Too few to match</span>}</td></tr>; })}
              </tbody></table></div>
              {compact ? null : <>
                <div><h3 className="font-semibold">Pitch-pair separation</h3><p className="text-sm text-ink-3">Pitch {last} compared with pitch {last - 1}, on average</p>
                  <dl className="num mt-1 grid grid-cols-2 gap-x-6 gap-y-1 text-sm md:grid-cols-4">{([["Velocity", f(sep!.velo), "mph"], ["Height at the plate", f(sep!.vert, 2), "ft"], ["Side to side at the plate", f(sep!.horz, 2, false), "ft apart"], ["Induced vertical break", f(sep!.ivb), "in"], ["Horizontal break", f(sep!.hb, 1, false), "in apart"], ["Release side", f(sep!.relSide, 2, false), "ft apart"], ["Release height", f(sep!.relHeight, 2, false), "ft apart"]] as const).map(([l, v, u]) => <div key={l}><dt className="text-ink-3">{l}</dt><dd className="font-medium">{v}{v === "Not in the files" ? "" : ` ${u}`}</dd></div>)}</dl></div>
                <div><h3 className="font-semibold">How those plate appearances ended</h3><ul className="num mt-1 flex flex-wrap gap-2 text-sm">{r.results.map((x) => <li key={x.result} className="inline-flex items-center gap-1"><ResultTag result={x.result} /> {x.n}</li>)}</ul></div>
              </>}
              <p className="text-sm text-ink-3">The comparison is {hitter ? "his" : "their"} pitches matching step {last} that came after a different setup, at least as deep in the plate appearance. The adjusted gap re-weights them to the same counts, pitcher hands and locations where there is enough data. Pitch quality, pitcher and game situation can still differ. These are sequencing proxies: the files hold no pitch trajectories, so nothing here measures a tunnel.</p>
            </div>
          </div>
        )}
      </div>
    </Section>
  );
}

/** Up to 60 recent sequences drawn pitch to pitch, with numbered average locations on top. */
function SequencePlot({ uids, k, hitter }: { uids: string[]; k: number; hitter: string | null }) {
  const q = useQuery<{ id: string; back: number; x: number; z: number; g: string | null; side: string }>(uids.length ? `WITH l AS (SELECT pitch_uid AS id, pa_uid, pa_pitch_seq AS s FROM enriched_pitches WHERE pitch_uid IN (${uids.slice(0, 400).map(sqlStr).join(",")}))
    SELECT l.id, CAST(l.s - e.pa_pitch_seq AS INTEGER) AS back, e.plate_loc_side AS x, e.plate_loc_height AS z, e.pitch_group AS g, e.batter_side AS side FROM l JOIN enriched_pitches e ON e.pa_uid = l.pa_uid AND e.pa_pitch_seq BETWEEN l.s - ${k - 1} AND l.s WHERE e.has_loc` : null);
  if (!q.data) return <Skeleton className="aspect-[8/9] h-auto" />;
  const steps = Array.from({ length: k }, (_, i) => { const p = q.data!.filter((r) => Number(r.back) === k - 1 - i); const by = new Map<string, number>(); p.forEach((r) => by.set(r.g ?? "Other", (by.get(r.g ?? "Other") ?? 0) + 1)); return { n: p.length, x: p.reduce((s, r) => s + r.x, 0) / p.length, z: p.reduce((s, r) => s + r.z, 0) / p.length, g: [...by].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "Other" }; }).filter((s) => s.n);
  const lines = uids.slice(0, 60).map((id) => q.data!.filter((r) => r.id === id).sort((a, b) => b.back - a.back)).filter((l) => l.length === k);
  const sides = new Set(q.data.map((r) => r.side));
  return (
    <figure>
      <svg data-chart viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={`Average location of each pitch in the sequence${hitter ? ` for ${displayName(hitter)}` : ""}`}>
        <ZoneFrame zones side={sides.size === 1 ? [...sides][0] : null} />
        <g fill="none" opacity={0.35}>{lines.map((l) => <polyline key={l[0].id} points={l.map((p) => `${sx(p.x)},${sy(p.z)}`).join(" ")} stroke="var(--ink-3)" />)}</g>
        {lines.flatMap((l) => l.map((p) => <circle key={`${p.id}${p.back}`} cx={sx(p.x)} cy={sy(p.z)} r={2.5} fill={GROUP_COLOR[p.g ?? "Other"]} opacity={0.6} />))}
        <polyline points={steps.map((s) => `${sx(s.x)},${sy(s.z)}`).join(" ")} fill="none" stroke="var(--ink)" strokeWidth={2} />
        {steps.map((s, i) => <g key={i}><circle cx={sx(s.x)} cy={sy(s.z)} r={13} fill={GROUP_COLOR[s.g]} stroke="var(--surface)" strokeWidth={2.5} /><text x={sx(s.x)} y={sy(s.z) + 5} textAnchor="middle" fontSize={15} fontWeight={700} fill="#fff">{i + 1}</text></g>)}
      </svg>
      <figcaption className="text-center text-[13px] text-ink-3">Numbered circles: average location. Lines: {lines.length} most recent. Catcher’s view.</figcaption>
    </figure>
  );
}
