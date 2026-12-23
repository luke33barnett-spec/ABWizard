"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { ArrowLeftRight, FileText, Star } from "lucide-react";
import { Counts } from "@/components/hitter/Counts";
import { Discipline } from "@/components/hitter/Discipline";
import { Traits } from "@/components/hitter/Dna";
import { Freeze } from "@/components/hitter/Freeze";
import { Overview } from "@/components/hitter/Overview";
import { PaLog } from "@/components/hitter/PaLog";
import { Sequences } from "@/components/hitter/Sequences";
import { Situational } from "@/components/hitter/Situational";
import { Trends } from "@/components/hitter/Trends";
import { Zone } from "@/components/hitter/Zone";
import { useData } from "@/components/providers/DataProvider";
import { useScan } from "@/components/providers/ScanProvider";
import { FindingList, ScanStatus } from "@/components/scout/Finding";
import { btn, Button, Empty, ErrorNote, Section, Skeleton } from "@/components/ui";
import { Diff, gap, Term, Val } from "@/components/ui/metric";
import { useRoster } from "@/hooks/useQuery";
import { displayName, fmtDate, hitterHref, OUR_TEAM_CODE } from "@/lib/baseball";
import { matesOf, SIDE_LABEL, type RosterRow } from "@/lib/profile";
import { describeFilter } from "@/lib/stats/filters";
import { fmtValue, readMetric, type MetricId } from "@/lib/stats/registry";
import { cn } from "@/lib/utils";

const VIEWS = [["overview", "Overview"], ["discipline", "Plate Discipline"], ["counts", "Counts"], ["freeze", "Freeze Report"], ["sequences", "Sequencing"], ["situational", "Situational"], ["zone", "Zone"], ["trends", "Trends"], ["scout", "Auto-Scout"], ["log", "PA Log"]] as const;
type V = (typeof VIEWS)[number][0];
const SUM: MetricId[] = ["ops", "k", "bb", "chase", "whiff", "heart_swing", "hard_hit"];

export function SummaryRow({ hitter, roster }: { hitter: string; roster: RosterRow[] }) {
  const me = roster.find((r) => r.batter_name === hitter);
  const mates = matesOf(roster, hitter, [...SUM, "avg", "obp", "slg"]);
  const s = (m: MetricId, r: object | undefined) => fmtValue(m, readMetric(r as never, m).value);
  return (
    <dl className="flex flex-wrap gap-x-8 gap-y-3">
      <div><dt className="text-sm text-ink-2"><Term id="avg" /> / <Term id="obp" /> / <Term id="slg" /></dt><dd className="num whitespace-nowrap text-xl font-semibold">{s("avg", me)} / {s("obp", me)} / {s("slg", me)}</dd><dd className="num text-[13px] text-ink-3">Teammates {s("avg", mates)} / {s("obp", mates)} / {s("slg", mates)}</dd></div>
      {SUM.map((m) => { const v = readMetric(me, m); return <div key={m}><dt className="text-sm text-ink-2"><Term id={m} /></dt><dd className="text-xl font-semibold"><Val v={v} sample={m !== "ops"} /></dd><dd className="text-[13px]"><Diff id={m} diff={gap(v, readMetric(mates, m))} /></dd></div>; })}
    </dl>
  );
}

function ScoutTab({ hitter }: { hitter: string }) {
  const { result, progress } = useScan(true);
  const src = result?.findings ?? progress?.findings;
  return <div className="space-y-6"><Section title="Auto-Scout" sub="From the team scan, so his numbers are always set against the same teammates."><ScanStatus /></Section>{src ? <FindingList findings={src.filter((f) => f.hitter === hitter)} perGroup={6} /> : null}</div>;
}

export function HitterProfile({ hitter }: { hitter: string }) {
  const { filters, setFilters, filter, hitters, periodText, teamLabel, user, updateUser } = useData();
  const { roster, error, retry } = useRoster();
  const router = useRouter();
  const raw = useSearchParams().get("view");
  const view: V = VIEWS.some((v) => v[0] === raw) ? (raw as V) : "overview";
  const known = hitters.find((h) => h.name === hitter);
  const moved = known ? null : hitters.find((h) => h.aliases.includes(hitter));
  useEffect(() => {
    if (moved) router.replace(hitterHref(moved.name));
  }, [moved, router]);
  useEffect(() => {
    if (known) updateUser((u) => (u.recents[0] === hitter ? u : { ...u, recents: [hitter, ...u.recents.filter((r) => r !== hitter)].slice(0, 12) }));
  }, [known, hitter, updateUser]);
  const go = (v: string) => { window.history.pushState(null, "", v === "overview" ? window.location.pathname : `?view=${v}`); window.scrollTo({ top: 0 }); };

  if (!known) return moved ? <Skeleton className="h-96" /> : <Empty title={`No hitter named ${displayName(hitter)}`} action={<Link className={btn()} href="/hitters">All hitters</Link>}>He may have been merged into another name, or the dataset changed.</Empty>;
  const me = roster?.find((r) => r.batter_name === hitter);
  const fav = user.favorites.includes(hitter);
  const outside = filters.team !== "ALL" && known.team !== filters.team && roster && !me;
  const chips = describeFilter({ ...filter, dateFrom: undefined, dateTo: undefined, lastPA: undefined, lastGames: undefined });
  const p = { hitter, roster: roster ?? [] };
  return (
    <div className="space-y-5">
      <header className="space-y-4">
        <nav aria-label="Breadcrumb" className="text-sm text-ink-2"><Link href="/hitters" className="hover:text-ink hover:underline">Hitters</Link> <span className="text-ink-3">/</span> {displayName(hitter)}</nav>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-[32px] font-semibold leading-10 tracking-tight">{displayName(hitter)}</h1>
            <p className="num text-ink-2">{me ? [SIDE_LABEL[me.side ?? ""], `${me.games} games`, `${me.overall_pa} PA`, `${readMetric(me, "pitches").den.toLocaleString()} pitches`, `${fmtDate(me.first_date)} to ${fmtDate(me.last_date)}`].filter(Boolean).join(" · ") : " "}</p>
            <p className="text-sm text-ink-3">{periodText}{chips.length ? `, ${chips.map((c) => c.label).join(", ")}` : ""}. Compared with {teamLabel === "Alabama" ? "Alabama teammates" : `other hitters (${teamLabel})`}.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button aria-pressed={fav} onClick={() => updateUser((u) => ({ ...u, favorites: fav ? u.favorites.filter((f) => f !== hitter) : [...u.favorites, hitter] }))}><Star className={cn(fav && "fill-warn text-warn")} aria-hidden />{fav ? "Favorite" : "Add favorite"}</Button>
            <Link className={btn()} href={`/compare?h=${encodeURIComponent(hitter)}`}><ArrowLeftRight aria-hidden /> Compare</Link>
            <Link className={btn("primary")} href={`/reports?h=${encodeURIComponent(hitter)}`}><FileText aria-hidden /> Generate report</Link>
          </div>
        </div>
      </header>
      {error ? <ErrorNote error={error} retry={retry} /> : !roster ? <><Skeleton className="h-20" /><Skeleton className="h-[520px]" /></> : !me ? (
        <Empty title="He has no pitches under the current filters" action={outside ? <Button onClick={() => setFilters({ team: known.team || "ALL" })}>Switch the team filter to {known.team === OUR_TEAM_CODE ? "Alabama" : known.team || "every hitter"}</Button> : undefined}>{outside ? "The team filter leaves him out." : `His data runs from ${fmtDate(known.first)} to ${fmtDate(known.last)}.`}</Empty>
      ) : (
        <>
          <SummaryRow hitter={hitter} roster={roster} />
          <Traits hitter={hitter} roster={roster} />
          <div role="tablist" aria-label="Profile sections" className="flex gap-1 overflow-x-auto border-b border-line-strong" onKeyDown={(e) => {
            const i = VIEWS.findIndex((v) => v[0] === view), d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
            if (d) { const n = VIEWS[(i + d + VIEWS.length) % VIEWS.length][0]; go(n); document.getElementById(`tab-${n}`)?.focus(); }
          }}>
            {VIEWS.map(([id, label]) => <button key={id} id={`tab-${id}`} type="button" role="tab" aria-selected={view === id} tabIndex={view === id ? 0 : -1} onClick={() => go(id)} className={cn("-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-[15px]", view === id ? "border-crimson-hi font-medium text-ink" : "border-transparent text-ink-2 hover:text-ink")}>{label}</button>)}
          </div>
          <div role="tabpanel" aria-labelledby={`tab-${view}`}>
            {view === "overview" ? <Overview {...p} go={go} /> : view === "discipline" ? <Discipline {...p} /> : view === "counts" ? <Counts {...p} /> : view === "freeze" ? <Freeze {...p} /> : view === "sequences" ? <Sequences {...p} /> : view === "situational" ? <Situational {...p} /> : view === "zone" ? <Zone {...p} /> : view === "trends" ? <Trends {...p} /> : view === "scout" ? <ScoutTab hitter={hitter} /> : <PaLog {...p} />}
          </div>
        </>
      )}
    </div>
  );
}
