"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, ChevronDown, ChevronUp, Expand, Maximize, X } from "lucide-react";
import { AskPage } from "@/components/ask/AskPage";
import { CompareHitters } from "@/components/compare/ComparePage";
import { useDrill, useMine } from "@/components/hitter/common";
import { FourPart } from "@/components/hitter/Discipline";
import { DnaBars, Traits } from "@/components/hitter/Dna";
import { SummaryRow } from "@/components/hitter/HitterProfile";
import { Explorer } from "@/components/hitter/Sequences";
import { useData } from "@/components/providers/DataProvider";
import { useInspector } from "@/components/providers/InspectorProvider";
import { useScan } from "@/components/providers/ScanProvider";
import { ReportSheet } from "@/components/report/ReportSheet";
import { FindingRow, ScanStatus } from "@/components/scout/Finding";
import { PeriodSelect } from "@/components/shell/FilterBar";
import { PlayerPicker } from "@/components/shell/PlayerPicker";
import { InsightList, MapPanel, TeamSummary, useTeam } from "@/components/team/TeamPage";
import { btn, Button, Check, Empty, Pop, Section, Segmented, Select, Skeleton, Tag } from "@/components/ui";
import { CountMatrix, COUNT_METRICS } from "@/components/viz/Counts";
import { svgToPng } from "@/components/viz/png";
import { PitchLegend, POINT_COLS, StrikeZonePlot, type PitchPoint } from "@/components/viz/StrikeZone";
import { useQuery, useRoster, useSplits } from "@/hooks/useQuery";
import { displayName } from "@/lib/baseball";
import type { RosterRow } from "@/lib/profile";
import { describeFilter } from "@/lib/stats/filters";
import { METRICS, type MetricId } from "@/lib/stats/registry";
import { cn } from "@/lib/utils";

const STEPS = [["team", "Team overview"], ["map", "Approach map"], ["dna", "Hitter DNA"], ["counts", "Count matrix"], ["decisions", "Swing decisions"], ["sequence", "Pitch sequencing"], ["scout", "Auto-Scout findings"], ["ask", "Ask ABWizard"], ["report", "Scouting report"]] as const;
type StepId = (typeof STEPS)[number][0];
const TEAM_STEPS: StepId[] = ["team", "map", "ask"];

export function PresentPage() {
  const { filter, periodText, teamLabel, filters, hitters, user } = useData();
  const { roster } = useRoster();
  const [on, setOn] = useState(false);
  const [i, setI] = useState(0);
  const [who, setWho] = useState<string | null>(null);
  const [big, setBig] = useState(false);
  const [versus, setVersus] = useState<string | null>(null);
  const steps = STEPS.filter((s) => !user.presentation.hidden.includes(s[0]));
  const order = useMemo(() => {
    const ok = user.presentation.hitters.filter((n) => hitters.some((h) => h.name === n));
    return ok.length ? ok : (roster ?? []).filter((r) => r.overall_pa >= filters.minPA).map((r) => r.batter_name);
  }, [user.presentation.hitters, hitters, roster, filters.minPA]);
  const hitter = who && hitters.some((h) => h.name === who) ? who : order[0] ?? null;
  const at = Math.min(i, steps.length - 1);
  const step = steps[at]?.[0] ?? "team";
  const move = (d: number) => { setVersus(null); setBig(false); setI(Math.max(0, Math.min(steps.length - 1, at + d))); window.scrollTo({ top: 0 }); };
  const turn = (d: number) => { if (!order.length) return; const k = order.indexOf(hitter ?? ""); setVersus(null); setWho(order[(k + d + order.length) % order.length]); };
  const full = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.().catch(() => undefined); };

  useEffect(() => {
    const el = document.documentElement;
    if (on) el.setAttribute("data-present", "");
    return () => el.removeAttribute("data-present");
  }, [on]);
  useEffect(() => {
    if (!on) return;
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest("[role=dialog],[role=listbox],[role=menu]")) return;
      // PageUp and PageDown are what most presentation clickers send.
      const act: Record<string, () => void> = { ArrowRight: () => move(1), PageDown: () => move(1), ArrowLeft: () => move(-1), PageUp: () => move(-1), n: () => turn(1), p: () => turn(-1), f: full, e: () => setBig((b) => !b) };
      const go = act[e.key] ?? (/^[1-9]$/.test(e.key) && steps[Number(e.key) - 1] ? () => { setVersus(null); setI(Number(e.key) - 1); } : null);
      if (go) { e.preventDefault(); go(); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }); // re-attached each render so it always sees the current step and hitter

  if (!on) return <Setup start={(n) => { setWho(n); setI(0); setOn(true); }} order={order} />;
  const chips = describeFilter({ ...filter, dateFrom: undefined, dateTo: undefined, lastPA: undefined, lastGames: undefined }).map((c) => c.label);
  const solo = !TEAM_STEPS.includes(step);
  return (
    <div className="flex min-h-screen flex-col">
      <header className="no-print sticky top-0 z-40 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line-strong bg-bg px-6 py-3">
        <p className="min-w-0"><span className="block truncate text-2xl font-semibold tracking-tight">{versus ? "Compare" : steps[at]?.[1]}{solo && hitter ? <span className="text-ink-2">, {displayName(hitter)}{versus ? ` and ${displayName(versus)}` : ""}</span> : null}</span><span className="num block truncate text-base text-ink-2">{[teamLabel, periodText, ...chips].join(" · ")}</span></p>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {solo ? <><Button onClick={() => turn(-1)} aria-label="Previous hitter" title="Previous hitter (P)"><ChevronUp /></Button><Pop key={hitter} align="end" trigger={<Button>{displayName(hitter)}</Button>}><PlayerPicker autoFocus onPick={(n) => { setVersus(null); setWho(n); }} /></Pop><Button onClick={() => turn(1)} aria-label="Next hitter" title="Next hitter (N)"><ChevronDown /></Button>
            {versus ? <Button onClick={() => setVersus(null)}>End comparison</Button> : <Pop key={`c${hitter}`} align="end" trigger={<Button>Compare</Button>}><PlayerPicker autoFocus exclude={hitter ? [hitter] : []} onPick={setVersus} /></Pop>}</> : null}
          <Button aria-pressed={big} onClick={() => setBig((b) => !b)} title="Enlarge the chart (E)"><Expand aria-hidden /> {big ? "Normal size" : "Enlarge"}</Button>
          <Button onClick={full} title="Fullscreen (F)" aria-label="Fullscreen"><Maximize /></Button>
          <Button onClick={() => { setOn(false); if (document.fullscreenElement) void document.exitFullscreen(); }}><X aria-hidden /> Exit</Button>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1800px] flex-1 px-6 py-6">
        {!roster ? <Skeleton className="h-[70vh]" /> : versus && hitter ? <CompareHitters names={[hitter, versus]} /> : solo && !(hitter && roster.some((r) => r.batter_name === hitter)) ? <Empty title="This hitter has no pitches under the current filters" /> : <Step key={`${step}${solo ? hitter : ""}`} id={step} hitter={hitter ?? ""} roster={roster} big={big} />}
      </main>
      <nav aria-label="Presentation steps" className="no-print sticky bottom-0 z-40 flex items-center gap-3 border-t border-line-strong bg-bg px-6 py-3">
        <Button onClick={() => move(-1)} disabled={at === 0}><ArrowLeft aria-hidden /> Back</Button>
        <ol className="flex flex-1 justify-center gap-1 overflow-x-auto">{steps.map(([id, l], k) => <li key={id}><button type="button" aria-current={k === at ? "step" : undefined} onClick={() => { setVersus(null); setI(k); }} className={cn("whitespace-nowrap rounded-md px-3 py-1.5 text-base", k === at ? "bg-surface-3 font-semibold" : "text-ink-2 hover:text-ink")}><span className="num">{k + 1}</span><span className="hidden 2xl:inline"> {l}</span></button></li>)}</ol>
        <Button variant="primary" onClick={() => move(1)} disabled={at === steps.length - 1}>Next <ArrowRight aria-hidden /></Button>
      </nav>
    </div>
  );
}

function Step({ id, hitter, roster, big }: { id: StepId; hitter: string; roster: RosterRow[]; big: boolean }) {
  const { user } = useData();
  if (id === "team") return <TeamStep big={big} />;
  if (id === "map") return <MapStep roster={roster} big={big} />;
  if (id === "dna") return <div className="space-y-6">{big ? null : <><SummaryRow hitter={hitter} roster={roster} /><Traits hitter={hitter} roster={roster} /></>}<div style={big ? { zoom: 1.45 } : { zoom: 1.15 }}><Section title="Roster percentiles"><DnaBars hitter={hitter} roster={roster} /></Section></div></div>;
  if (id === "counts") return <CountStep hitter={hitter} big={big} />;
  if (id === "decisions") return <DecisionStep hitter={hitter} big={big} />;
  if (id === "sequence") return <Explorer hitter={hitter} compact />;
  if (id === "scout") return <ScoutStep hitter={hitter} big={big} />;
  if (id === "ask") return <AskPage embedded hitter={hitter} />;
  return <div className="overflow-x-auto" style={{ zoom: big ? 1.6 : 1.2 }}><ReportSheet hitter={hitter} detailed={false} footer={user.reportFooter} notes={user.reports.find((r) => r.hitter === hitter && r.notes)?.notes ?? ""} /></div>;
}
function TeamStep({ big }: { big: boolean }) {
  const { roster, prev, cmp, insights } = useTeam();
  if (!roster) return <Skeleton className="h-96" />;
  return <div className="space-y-6"><Section><div style={{ zoom: big ? 1.4 : 1.15 }}><TeamSummary roster={roster} prev={prev} prevLabel={cmp?.prevLabel} /></div></Section>{big ? null : <Section title="What stands out" sub={cmp ? `Change compares ${cmp.curLabel} with ${cmp.prevLabel}.` : undefined}>{insights ? <InsightList insights={insights} cmp={cmp} /> : <Skeleton className="h-32" />}</Section>}</div>;
}
function MapStep({ roster, big }: { roster: RosterRow[]; big: boolean }) {
  const [sel, setSel] = useState<string[]>([]);
  return <Section><MapPanel roster={roster} selected={sel} setSelected={setSel} height={big ? 820 : 620} /></Section>;
}
function CountStep({ hitter, big }: { hitter: string; big: boolean }) {
  const { filters } = useData();
  const drill = useDrill(hitter);
  const [m, setM] = useState<MetricId>("swing");
  const [mode, setMode] = useState<"raw" | "diff">("diff");
  const s = useSplits(hitter, { c: "count_str" }, COUNT_METRICS);
  return <Section actions={<><Select label="Statistic" value={m} onChange={setM} options={COUNT_METRICS.map((x) => ({ value: x, label: METRICS[x].name }))} /><Segmented label="Show" value={mode} onChange={setMode} options={[{ value: "diff", label: "Against teammates" }, { value: "raw", label: "His rate" }]} /></>} title={METRICS[m].name}>{s.splits ? <div className="mx-auto max-w-[1100px]" style={{ zoom: big ? 1.5 : 1.25 }}><CountMatrix splits={s.splits} metric={m} mode={mode} minN={filters.minN} onPick={(c) => drill(m, `count_str = '${c}'`, `${c} counts`)} /></div> : <Skeleton className="h-96" />}</Section>;
}
function DecisionStep({ hitter, big }: { hitter: string; big: boolean }) {
  const mine = useMine(hitter);
  const { openPa } = useInspector();
  const [show, setShow] = useState<"chase" | "take">("take");
  const q = useQuery<PitchPoint>(`SELECT ${POINT_COLS} FROM enriched_pitches WHERE ${mine} AND has_loc AND ${show === "take" ? "attack_zone = 'Heart' AND is_take" : "in_zone = FALSE AND is_swing"} ORDER BY game_date DESC, pitch_uid LIMIT 400`);
  return (
    <div className={cn("grid items-start gap-6", !big && "xl:grid-cols-[minmax(0,1fr)_520px]")}>
      {big ? null : <Section title="Four kinds of decision"><FourPart hitter={hitter} /></Section>}
      <Section title={show === "take" ? "Heart strikes he took" : "Balls he chased"} actions={<Segmented label="Show" value={show} onChange={setShow} options={[{ value: "take", label: "Takes" }, { value: "chase", label: "Chases" }]} />}>
        {q.data ? <div style={{ zoom: big ? 1.7 : 1.1 }}><StrikeZonePlot pitches={q.data} onPitch={(p) => openPa(p.pa_uid)} /><PitchLegend className="justify-center" /></div> : <Skeleton className="h-96" />}
      </Section>
    </div>
  );
}
function ScoutStep({ hitter, big }: { hitter: string; big: boolean }) {
  const { result, progress } = useScan(true);
  const [all, setAll] = useState(false);
  const list = (result?.findings ?? progress?.findings ?? []).filter((f) => all || f.hitter === hitter).slice(0, big ? 4 : 8);
  return <Section title={all ? "Strongest findings on the team" : "What stands out about him"} actions={<Segmented label="Whose" value={all ? "team" : "one"} onChange={(v) => setAll(v === "team")} options={[{ value: "one", label: displayName(hitter) }, { value: "team", label: "Team" }]} />}>{result ? null : <ScanStatus />}{list.length ? <ul className={cn("divide-y divide-line", !big && "gap-x-12 2xl:grid 2xl:grid-cols-2")} style={{ zoom: big ? 1.35 : 1.1 }}>{list.map((f) => <FindingRow key={f.id} f={f} showHitter={all} />)}</ul> : result ? <p className="text-ink-2">Nothing about him stands out beyond chance.</p> : null}</Section>;
}

// ---------------------------------------------------------------------------
type State = "ok" | "warn" | "bad" | "wait";
function Setup({ start, order }: { start: (n: string | null) => void; order: string[] }) {
  const { summary, filters, setFilters, periodText, teamLabel, db, version, user, updateUser, savedAt, status } = useData();
  const { roster } = useRoster();
  const scan = useScan(true);
  const ping = useQuery("SELECT count(*) AS n FROM enriched_pitches");
  const [draw, setDraw] = useState<State>("wait");
  const [pop, setPop] = useState(0);
  const pres = user.presentation;
  useEffect(() => {
    let live = true;
    // Really draws a chart and turns it into a PNG: the same path exports use.
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 20 20");
    svg.innerHTML = '<circle cx="10" cy="10" r="8" fill="#9e1b32"/>';
    document.body.append(svg);
    svgToPng(svg, "Check", "").then((b) => live && setDraw(b.size > 100 ? "ok" : "bad"), () => live && setDraw("bad")).finally(() => svg.remove());
    return () => { live = false; };
  }, []);
  const n = roster?.length ?? 0;
  const eligible = roster?.filter((r) => r.overall_pa >= filters.minPA).length ?? 0;
  const checks: [string, State, string][] = [
    ["Data is loaded", summary ? "ok" : "bad", summary ? `${summary.pitches.toLocaleString()} pitches from ${summary.files.length} files` : "Import files on the Data page"],
    ["Dataset", summary?.files.some((f) => /demo/i.test(f.source_file)) ? "warn" : "ok", summary?.files.some((f) => /demo/i.test(f.source_file)) ? "This is the fictional demo data" : `${teamLabel}, ${n} hitters`],
    ["Dates", roster ? (n ? "ok" : "bad") : "wait", periodText],
    ["Filters give enough data", roster ? (eligible >= 2 ? "ok" : eligible ? "warn" : "bad") : "wait", `${eligible} hitters with ${filters.minPA}+ PA`],
    ["Local database", db && status === "ready" ? (ping.error ? "bad" : ping.data ? "ok" : "wait") : "bad", ping.error ?? "Answers queries on this computer"],
    ["Charts and export", draw, draw === "bad" ? "This browser blocked chart export. Printing still works" : "Chart drawing and PNG export tested"],
    ["Printing to PDF", typeof window !== "undefined" && typeof window.print === "function" ? "ok" : "bad", "Uses this browser’s print window"],
    ["Auto-Scout", scan.result ? "ok" : scan.error ? "bad" : "wait", scan.result ? "Findings are saved for these filters" : scan.error ?? `Scanning${scan.progress ? `, ${scan.progress.done} of ${scan.progress.total}` : ""}`],
    ["Saved in this browser", savedAt ? "ok" : "warn", savedAt ? "Data survives closing the tab" : "The data is only in memory. Export a backup"],
    ["AI credentials", "ok", "None needed. The app has no AI service"],
  ];
  const word: Record<State, ReactNode> = { ok: <Tag tone="good">Ready</Tag>, warn: <Tag tone="warn">Check</Tag>, bad: <Tag tone="bad">Problem</Tag>, wait: <Tag>Working</Tag> };
  const set = (p: Partial<typeof pres>) => updateUser((u) => ({ ...u, presentation: { ...u.presentation, ...p } }));
  const all = checks.every((c) => c[1] === "ok");
  const mv = (k: number, d: number) => { const l = [...pres.hitters]; [l[k], l[k + d]] = [l[k + d], l[k]]; set({ hitters: l }); };
  return (
    <main className="mx-auto w-full max-w-6xl space-y-5 px-6 py-8" data-version={version}>
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-[28px] font-semibold tracking-tight">Presentation mode</h1><p className="text-ink-2">Check the room setup, choose the hitters, then start.</p></div><div className="flex gap-2"><Link href="/" className={btn()}>Exit presentation mode</Link><Button variant="primary" onClick={() => start(order[0] ?? null)} disabled={!order.length}>Start presenting</Button></div></div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Readiness" sub={all ? "Everything is ready." : "Items marked Check or Problem need a look first."}><ul className="divide-y divide-line">{checks.map(([l, s, d]) => <li key={l} className="flex items-center justify-between gap-3 py-2"><span><span className="font-medium">{l}</span><span className="num block text-sm text-ink-2">{d}</span></span>{word[s]}</li>)}</ul></Section>
        <div className="space-y-5">
          <Section title="Dates"><PeriodSelect value={filters.period} onChange={(period) => setFilters({ period })} label="Dates" /><p className="pt-2 text-sm text-ink-3">Other filters stay as they are on the main pages.</p></Section>
          <Section title="Hitters, in order" sub={pres.hitters.length ? undefined : `Every hitter with ${filters.minPA}+ PA, unless you choose`} actions={<><Pop key={pop} align="end" trigger={<Button size="sm">Add hitter</Button>}><PlayerPicker autoFocus exclude={pres.hitters} onPick={(h) => { set({ hitters: [...pres.hitters, h] }); setPop((x) => x + 1); }} /></Pop>{pres.hitters.length ? <Button size="sm" variant="ghost" onClick={() => set({ hitters: [] })}>Clear</Button> : null}</>}>
            <ol className="divide-y divide-line">{pres.hitters.map((h, k) => <li key={h} className="flex items-center gap-2 py-1.5"><span className="num w-6 text-ink-3">{k + 1}</span><span className="flex-1">{displayName(h)}</span><Button size="sm" variant="ghost" aria-label={`Move ${displayName(h)} up`} disabled={!k} onClick={() => mv(k, -1)}><ChevronUp /></Button><Button size="sm" variant="ghost" aria-label={`Move ${displayName(h)} down`} disabled={k === pres.hitters.length - 1} onClick={() => mv(k, 1)}><ChevronDown /></Button><Button size="sm" variant="ghost" aria-label={`Remove ${displayName(h)}`} onClick={() => set({ hitters: pres.hitters.filter((x) => x !== h) })}><X /></Button></li>)}</ol>
          </Section>
          <Section title="Steps"><div className="grid gap-2 sm:grid-cols-2">{STEPS.map(([id, l], k) => <Check key={id} checked={!pres.hidden.includes(id)} onChange={(v) => { const hidden = v ? pres.hidden.filter((x) => x !== id) : [...pres.hidden, id]; if (hidden.length < STEPS.length) set({ hidden }); }}>{k + 1}. {l}</Check>)}</div></Section>
          <p className="text-sm text-ink-3">Your choices are saved in this browser. Keys: right and left arrows or a clicker change steps, N and P change hitters, 1 to 9 jump, E enlarges, F is fullscreen. To present from another computer, export a backup on the Data page here and restore it there.</p>
        </div>
      </div>
    </main>
  );
}
