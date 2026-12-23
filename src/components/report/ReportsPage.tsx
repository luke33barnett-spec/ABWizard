"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { Image as ImageIcon, Printer, Save, Trash2 } from "lucide-react";
import { useData } from "@/components/providers/DataProvider";
import { ReportSheet } from "@/components/report/ReportSheet";
import { PlayerPicker } from "@/components/shell/PlayerPicker";
import { Button, Check, Empty, Menu, PageHead, Pop, Section } from "@/components/ui";
import { saveBlob, svgToPng } from "@/components/viz/png";
import { useRoster } from "@/hooks/useQuery";
import { displayName, fmtDate } from "@/lib/baseball";
import type { SavedReport } from "@/lib/userdata";

export function ReportsPage() {
  const { hitters, filters, setFilters, periodText, user, updateUser, setNotice, teamLabel } = useData();
  const params = useSearchParams();
  const h = params.get("h"), id = params.get("id"), team = params.get("team") === "1";
  const saved = user.reports.find((r) => r.id === id) ?? null;
  const hitter = h && hitters.some((x) => x.name === h) ? h : null;
  const { roster } = useRoster();
  const [detailed, setDetailed] = useState(saved?.detailed ?? false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [ready, setReady] = useState<Record<string, boolean>>({});
  const onReady = useCallback((n: string, ok: boolean) => setReady((r) => (r[n] === ok ? r : { ...r, [n]: ok })), []);
  const list = useMemo(() => (team ? (roster ?? []).filter((r) => r.overall_pa >= filters.minPA).map((r) => r.batter_name) : hitter ? [hitter] : []), [team, roster, filters.minPA, hitter]);
  const done = list.filter((n) => ready[n]).length;
  const notesOf = (n: string) => draft[n] ?? (saved?.hitter === n ? saved.notes : user.reports.find((r) => r.hitter === n && r.notes)?.notes) ?? "";
  const go = (q: string) => window.history.pushState(null, "", `/reports${q}`);
  const print = () => {
    const t = document.title;
    document.title = team ? `${teamLabel} hitter reports` : `${displayName(hitter)} report`; // the browser uses this as the PDF file name
    window.addEventListener("afterprint", () => { document.title = t; }, { once: true });
    window.print();
  };
  const save = () => {
    const now = new Date().toISOString();
    const made: SavedReport[] = list.map((n) => ({ id: saved?.hitter === n ? saved.id : crypto.randomUUID(), hitter: n, createdAt: now, filters, notes: notesOf(n), detailed }));
    const ids = new Set(made.map((m) => m.id));
    updateUser((u) => ({ ...u, reports: [...made, ...u.reports.filter((r) => !ids.has(r.id))].slice(0, 300) }));
    if (!team) go(`?h=${encodeURIComponent(list[0])}&id=${made[0].id}`);
    setNotice(`${made.length} report${made.length > 1 ? "s" : ""} saved in this browser. Saved reports keep their filters and notes; numbers are recalculated from the data when opened.`);
  };
  const charts: [string, string][] = [["Hitter DNA percentiles", "Hitter DNA"], ["Rate by count", "Swing rate by count"], ["Chased", "Chase locations"], ["Strikes taken", "Strikes taken"], ...(detailed ? ([["Rolling Chase Rate", "Rolling chase rate"], ["Rolling Whiff Rate", "Rolling whiff rate"]] as [string, string][]) : [])];
  const png = async (label: string, title: string) => {
    const svg = [...document.querySelectorAll<SVGSVGElement>("[data-sheet] svg[data-chart]")].find((s) => s.getClientRects().length > 0 && s.getAttribute("aria-label")?.startsWith(label));
    if (!svg) return setNotice("That chart is not on this report.");
    try {
      saveBlob(await svgToPng(svg, `${displayName(hitter)}: ${title}`, `${teamLabel} · ${periodText} · imported tracking data`, 3), `${displayName(hitter)}-${title}`.replace(/[^\w]+/g, "-").toLowerCase() + ".png");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "The chart could not be saved.");
    }
  };
  return (
    <div className="space-y-5 print:space-y-0">
      <div className="no-print space-y-4">
        <PageHead title={team ? "Team reports" : hitter ? `${displayName(hitter)} report` : "Reports"} sub={list.length ? "Uses the filters above. Choose Save as PDF in the print window to keep a file." : "One-page development reports, built on this computer"} actions={list.length ? <>
          <Check checked={detailed} onChange={setDetailed}>Detailed, 3 pages</Check>
          <Check checked={user.reportFooter} onChange={(v) => updateUser((u) => ({ ...u, reportFooter: v }))}>Confidential footer</Check>
          {team ? null : <Menu trigger={<Button><ImageIcon aria-hidden /> Chart PNG</Button>} items={charts.map(([a, t]) => ({ label: t, onSelect: () => void png(a, t) }))} />}
          <Button onClick={save}><Save aria-hidden /> Save</Button>
          <Button variant="primary" onClick={print} disabled={done < list.length}><Printer aria-hidden /> {done < list.length ? `Preparing ${done} of ${list.length}` : "Print or save PDF"}</Button>
        </> : null} />
        <div className="flex flex-wrap gap-2">
          <Pop key={hitter ?? "none"} trigger={<Button>{hitter && !team ? "Change hitter" : "Choose a hitter"}</Button>}><PlayerPicker autoFocus onPick={(n) => go(`?h=${encodeURIComponent(n)}`)} /></Pop>
          {team ? null : <Button onClick={() => go("?team=1")}>Report for every hitter</Button>}
          {list.length ? <Button variant="ghost" onClick={() => go("")}>All reports</Button> : null}
        </div>
      </div>
      {list.length ? <div className="space-y-6 overflow-x-auto pb-4 print:space-y-0 print:overflow-visible print:pb-0">{list.map((n) => <ReportSheet key={`${n}${detailed}`} hitter={n} detailed={detailed} footer={user.reportFooter} notes={notesOf(n)} onNotes={(v) => setDraft((d) => ({ ...d, [n]: v }))} onReady={onReady} />)}</div>
        : team && roster ? <Empty title={`No hitter has ${filters.minPA} plate appearances with these filters`} /> : (
          <Section title="Saved reports">
            {user.reports.length ? <ul className="divide-y divide-line">{user.reports.map((r) => <li key={r.id} className="flex flex-wrap items-center gap-3 py-2.5"><span className="min-w-0 flex-1"><strong className="font-medium">{displayName(r.hitter)}</strong><span className="block truncate text-sm text-ink-2">{fmtDate(r.createdAt)}{r.detailed ? ", detailed" : ""}{r.notes ? `. ${r.notes}` : ""}</span></span><Button size="sm" onClick={() => { setFilters(r.filters); setDetailed(r.detailed); go(`?h=${encodeURIComponent(r.hitter)}&id=${r.id}`); }}>Open with its filters</Button><Button size="sm" variant="ghost" aria-label={`Delete report for ${displayName(r.hitter)}`} onClick={() => updateUser((u) => ({ ...u, reports: u.reports.filter((x) => x.id !== r.id) }))}><Trash2 /></Button></li>)}</ul> : <p className="text-ink-2">None yet. Choose a hitter, add notes, then save.</p>}
          </Section>
        )}
    </div>
  );
}
