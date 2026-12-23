"use client";

import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { Download, Trash2, Upload } from "lucide-react";
import { useData } from "@/components/providers/DataProvider";
import { Button, Check, Empty, ErrorNote, inputCls, Modal, PageHead, Section, Select, Skeleton, Tag } from "@/components/ui";
import { saveBlob } from "@/components/viz/png";
import { useQuery } from "@/hooks/useQuery";
import { useTask } from "@/hooks/useTask";
import type { BackupContents } from "@/lib/backup";
import { displayName, fmtDate } from "@/lib/baseball";
import { addMerge, loadOverlap, markDifferent, refKey, reverseMerge, suggestDuplicates, type DuplicateSuggestion, type PlayerRef, type PlayerSource } from "@/lib/identity";
import type { FileReport } from "@/lib/ingest";
import { loadFileQuality, loadGameOverlaps, loadQuality, type FileQuality, type QualityTotals } from "@/lib/quality";
import { sqlStr } from "@/lib/stats/filters";
import { fmtMetric, METRICS, metricCols, readMetric, type MetricId } from "@/lib/stats/registry";
import { cn } from "@/lib/utils";

const nf = (n: number) => n.toLocaleString();
const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(1)}%` : "—");

export function DataPage() {
  const { status, summary, error, retryBoot } = useData();
  const [tab, setTab] = useState("import");
  const tabs = [["import", "Import and backup"], ["quality", "Data quality"], ["players", "Player identities"], ["games", "Games and periods"]];
  return (
    <div className="space-y-5">
      <PageHead title="Data" sub={summary ? `${nf(summary.pitches)} pitches, ${nf(summary.completePas)} completed plate appearances, ${summary.games} games, ${fmtDate(summary.minDate)} to ${fmtDate(summary.maxDate)}` : "Files are read and stored in this browser. Nothing is uploaded."} />
      {status === "restore-failed" ? <div className="space-y-2"><ErrorNote error={`Your saved data is still in this browser but could not be opened. ${error ?? ""} Importing is paused so it cannot be overwritten.`} retry={retryBoot} /></div> : status === "error" ? <ErrorNote error={error ?? "The local database could not start."} retry={retryBoot} /> : null}
      {summary ? <div role="tablist" aria-label="Data sections" className="flex gap-1 overflow-x-auto border-b border-line-strong">{tabs.map(([id, l]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={cn("-mb-px whitespace-nowrap border-b-2 px-3 py-2", tab === id ? "border-crimson-hi font-medium" : "border-transparent text-ink-2 hover:text-ink")}>{l}</button>)}</div> : null}
      {tab === "import" || !summary ? <ImportTab /> : status === "loading" ? <Skeleton className="h-96" /> : tab === "quality" ? <QualityTab /> : tab === "players" ? <PlayersTab /> : <GamesTab />}
    </div>
  );
}

// ---------------------------------------------------------------------------
function ImportTab() {
  const { status, summary, loadFiles, loadDemo, progress, lastIngest, savedAt, exportBackup, readBackupFile, restoreBackup, clearData, setNotice, user } = useData();
  const [over, setOver] = useState(false);
  const [wipe, setWipe] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [bk, setBk] = useState<BackupContents | null>(null);
  const files = useRef<HTMLInputElement>(null), backup = useRef<HTMLInputElement>(null);
  const locked = status === "booting" || status === "loading" || status === "error" || status === "restore-failed";
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Section title="Import CSV files" sub="TrackMan and TruMedia exports, any number at once. New files are added to what is here. Repeated pitches are removed.">
        <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); if (!locked) void loadFiles([...e.dataTransfer.files]); }}
          className={cn("flex min-h-44 flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed p-6 text-center", over ? "border-accent bg-surface-2" : "border-line-strong")}>
          {status === "loading" || status === "booting" ? <p role="status">{progress ?? "Working"}…</p> : <><p>Drop CSV files here</p><Button variant="primary" disabled={locked} onClick={() => files.current?.click()}><Upload aria-hidden /> Choose files</Button></>}
          <input ref={files} type="file" multiple accept=".csv,.txt" className="hidden" aria-label="CSV files" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; void loadFiles(f); }} />
        </div>
        {lastIngest ? <ul className="mt-4 divide-y divide-line text-sm">{lastIngest.files.map((f) => <li key={f.fileName} className="py-2"><span className="font-medium">{f.fileName}</span>: {f.error ? <span className="text-bad">{f.error}</span> : <span className="num text-ink-2">{nf(f.mappedRows)} of {nf(f.totalRecords)} rows read as {f.format}{f.skipped ? `. ${nf(f.skipped)} skipped: ${Object.entries(f.skipReasons).map(([r, n]) => `${r} (${n})`).join(", ")}` : ""}</span>}</li>)}</ul> : null}
        {!summary && !locked ? <p className="mt-4 text-sm text-ink-2">No files at hand? <button type="button" className="text-accent hover:underline" onClick={() => void loadDemo()}>Load fictional demo data</button></p> : null}
      </Section>
      <Section title="Backup" sub="One file with every pitch, player merge, saved report, note, period and preference. Use it before big changes, or to open the same data on another computer or web address.">
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" disabled={!summary || busy} onClick={async () => { setBusy(true); try { saveBlob(await exportBackup(), `abwizard-backup-${new Date().toISOString().slice(0, 10)}.abw`); } catch (e) { setNotice(e instanceof Error ? e.message : "The backup could not be created."); } setBusy(false); }}><Download aria-hidden /> {busy ? "Preparing" : "Export backup"}</Button>
          <Button disabled={status === "booting" || status === "loading" || status === "error"} onClick={() => backup.current?.click()}>Restore a backup</Button>
          <input ref={backup} type="file" accept=".abw,.gz" className="hidden" aria-label="Backup file" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; try { setBk(await readBackupFile(f)); } catch (x) { setNotice(x instanceof Error ? x.message : "That file could not be read."); } }} />
        </div>
        <p className="num mt-3 text-sm text-ink-2">{savedAt ? `Last saved in this browser ${new Date(savedAt).toLocaleString()}.` : summary ? "This data is not saved in the browser yet." : ""} A backup contains player data. Keep it as private as the CSV files.</p>
        <p className="mt-2 text-sm text-ink-3">Browser storage belongs to one browser on one computer at one web address. A preview link and the main site do not share data, and clearing site data erases it.</p>
        {summary || status === "restore-failed" ? <div className="mt-5 border-t border-line pt-4"><Button variant="danger" onClick={() => { setWipe(true); setTyped(""); }}><Trash2 aria-hidden /> Delete all pitch data</Button></div> : null}
      </Section>
      <Modal open={bk !== null} onClose={() => setBk(null)} title="Restore this backup?" sub={bk ? `Made ${new Date(bk.createdAt).toLocaleString()}` : undefined}>
        {bk ? <div className="space-y-4"><p className="num">{nf(bk.pitches)} pitches, {bk.reports.length} files, {bk.userData.identity.merges.filter((m) => !m.reversedAt).length} player merges, {bk.userData.reports.length} saved reports, {bk.userData.annotations.length} notes.</p>{summary || user.reports.length ? <p className="text-warn">This replaces what is in this browser now{summary ? ` (${nf(summary.pitches)} pitches)` : ""}. Export a backup first if you want to keep it.</p> : null}<div className="flex gap-2"><Button variant="primary" onClick={() => { const b = bk; setBk(null); void restoreBackup(b); }}>Restore</Button><Button onClick={() => setBk(null)}>Cancel</Button></div></div> : null}
      </Modal>
      <Modal open={wipe} onClose={() => setWipe(false)} title="Delete all pitch data from this browser?" sub="Merges, notes, saved reports and periods are kept.">
        <div className="space-y-4"><p>This cannot be undone. You would need your CSV files or a backup to get the pitches back.</p><label className="block space-y-1 text-sm">Type DELETE to confirm<input className={`${inputCls} w-full`} value={typed} onChange={(e) => setTyped(e.target.value)} /></label><div className="flex gap-2"><Button variant="danger" disabled={typed !== "DELETE"} onClick={() => { setWipe(false); void clearData(); }}>Delete pitch data</Button><Button onClick={() => setWipe(false)}>Cancel</Button></div></div>
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------------------
type Tier = "ok" | "note" | "check";
function QualityTab() {
  const { db, version, summary, sources, user, reports } = useData();
  const task = useTask(useMemo(() => (db && version ? async () => ({ t: await loadQuality(db), files: await loadFileQuality(db), overlap: await loadGameOverlaps(db), dup: suggestDuplicates(sources, user.identity).length }) : null), [db, version, sources, user.identity]));
  const [file, setFile] = useState<string | null>(null);
  if (task.error) return <ErrorNote error={task.error} />;
  if (!task.data || !summary) return <Skeleton className="h-[520px]" />;
  const { t, files, overlap, dup } = task.data;
  const unknown = [...new Set(reports.flatMap((r) => r.mapping?.unmapped ?? []))];
  const rows: [string, number, number | null, string, Tier][] = [
    ["Exact duplicate pitches removed", t.duplicates, t.raw_rows, "The same pitch in more than one file. Counted once.", t.duplicates ? "note" : "ok"],
    ["Possible duplicate players", dup, null, "Reviewed by you under Player identities. Nothing is merged on its own.", dup ? "check" : "ok"],
    ["Missing pitch location", t.no_location, t.pitches, "Left out of zone, chase and freeze rates.", tier(t.no_location, t.pitches)],
    ["Missing pitch type", t.no_type, t.pitches, "Left out of pitch-type splits.", tier(t.no_type, t.pitches)],
    ["Unusual pitch type (Other)", t.other_type, t.pitches, "Shown as Other, not in a family.", tier(t.other_type, t.pitches)],
    ["Balls in play without exit velocity", t.no_ev, t.in_play, "Left out of exit velocity and hard-hit rates, never counted as zero.", tier(t.no_ev, t.in_play, 0.15)],
    ["Incomplete plate appearances", t.incomplete_pas, t.pas, "No final result. Their pitches count; they are not plate appearances in rates.", tier(t.incomplete_pas, t.pas)],
    ["Plate appearances missing their first pitch", t.no_first_pitch, t.pas, "Left out of first-pitch rates.", tier(t.no_first_pitch, t.pas)],
    ["Plate appearances with a missing pitch inside", t.gap_pas, t.pas, "Sequences never cross the gap.", tier(t.gap_pas, t.pas)],
    ["Counts rebuilt from earlier pitches", t.counts_rebuilt, t.pitches, "The file had no count for these.", t.counts_rebuilt ? "note" : "ok"],
    ["Counts that disagree with the pitches before", t.count_conflicts, t.pitches, "The file’s count is kept.", tier(t.count_conflicts, t.pitches, 0.01)],
    ["Pitches with no count", t.no_count, t.pitches, "Left out of count splits.", tier(t.no_count, t.pitches)],
    ["Balls in play without a result", t.no_result, t.in_play, "Counted as balls in play, not as at-bats.", tier(t.no_result, t.in_play)],
    ["Unknown pitch call", t.unknown_call, t.pitches, "Left out of swing and take rates.", tier(t.unknown_call, t.pitches)],
    ["Missing pitcher hand", t.no_pitcher_hand, t.pitches, "Left out when a hand filter is on.", tier(t.no_pitcher_hand, t.pitches)],
    ["Missing batter side", t.no_batter_side, t.pitches, "Left out of inside and away.", tier(t.no_batter_side, t.pitches)],
    ["Missing date", t.no_date, t.pitches, "Left out when dates are filtered.", t.no_date ? "check" : "ok"],
  ];
  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4 xl:grid-cols-7">{[["Files", summary.files.length], ["Games", summary.games], ["Hitters", summary.hitters], ["Alabama hitters", summary.ourHitters], ["Pitches", summary.pitches], ["Plate appearances", summary.pas], ["Completed", summary.completePas]].map(([l, v]) => <div key={l}><dt className="text-sm text-ink-2">{l}</dt><dd className="num text-2xl font-semibold">{nf(Number(v))}</dd></div>)}</dl>
      <Section flush title="What is missing or unusual" sub="And how each case is handled"><div className="overflow-x-auto border-t border-line"><table className="tbl"><thead><tr><th scope="col">Check</th><th>Found</th><th>Share</th><th className="l">What the app does</th><th className="l">Status</th></tr></thead><tbody>{rows.map(([l, n, d, what, s]) => <tr key={l}><td>{l}</td><td>{nf(n)}</td><td>{d === null ? "" : pct(n, d)}</td><td className="l whitespace-normal! text-ink-2">{what}</td><td className="l"><Tag tone={s === "ok" ? "good" : s === "note" ? "neutral" : "warn"}>{s === "ok" ? "Clean" : s === "note" ? "Handled" : "Worth a look"}</Tag></td></tr>)}</tbody></table></div></Section>
      {overlap.length ? <Section title="Possibly the same game twice" sub="Different game IDs on the same date share most of their pitches. If these are one game exported from two systems, its pitches are counted twice."><ul className="num divide-y divide-line text-sm">{overlap.map((o) => <li key={o.a + o.b} className="py-2">{fmtDate(o.game_date)}: {o.a} ({nf(o.a_pitches)}) and {o.b} ({nf(o.b_pitches)}), {nf(o.shared)} pitches in common</li>)}</ul></Section> : null}
      <Section flush title="By file"><div className="overflow-x-auto border-t border-line"><table className="tbl pin"><thead><tr><th scope="col">File</th><th className="l">Format</th><th>Games</th><th>Pitches</th><th>No location</th><th>No type</th><th>No exit velo</th><th>Incomplete PA</th><th>Rows skipped</th><th className="l">Warnings</th></tr></thead><tbody>{files.map((f) => { const r = reports.find((x) => x.fileName === f.source_file); const w = fileWarnings(f, r); return <tr key={f.source_file}><td><button type="button" className="max-w-72 truncate font-medium hover:underline" onClick={() => setFile(f.source_file)}>{f.source_file}</button></td><td className="l">{r?.format ?? summary.files.find((x) => x.source_file === f.source_file)?.source_format}</td><td>{f.games}</td><td>{nf(f.pitches)}</td><td>{pct(f.no_location, f.pitches)}</td><td>{pct(f.no_type, f.pitches)}</td><td>{pct(f.no_ev, f.in_play)}</td><td>{f.incomplete_pas}</td><td>{r ? r.skipped : "—"}</td><td className="l whitespace-normal! text-ink-2">{w.length ? w.join(" ") : "None"}</td></tr>; })}</tbody></table></div></Section>
      {unknown.length ? <Section title="Columns the app does not use" sub="Kept in your files, not imported"><p className="text-sm text-ink-2">{unknown.join(", ")}</p></Section> : null}
      <Modal open={file !== null} onClose={() => setFile(null)} title={file ?? ""} sub="How its columns were read"><Mapping r={reports.find((r) => r.fileName === file)} /></Modal>
    </div>
  );
}
const tier = (n: number, d: number, at = 0.05): Tier => (!n ? "ok" : n / Math.max(1, d) > at ? "check" : "note");
function fileWarnings(f: FileQuality | (FileQuality & QualityTotals), r?: FileReport): string[] {
  const w: string[] = [];
  if (f.no_location / f.pitches > 0.2) w.push("Many pitches have no location.");
  if (f.no_type / f.pitches > 0.1) w.push("Many pitches have no type.");
  if (f.in_play && f.no_ev / f.in_play > 0.4) w.push("Most balls in play have no exit velocity.");
  if (f.no_date) w.push("Some pitches have no date.");
  if (f.count_conflicts / f.pitches > 0.02) w.push("Counts disagree with the pitches.");
  if (r?.skipped) w.push(`${r.skipped} rows skipped.`);
  return w;
}
function Mapping({ r }: { r?: FileReport }) {
  if (!r?.mapping) return <p className="text-ink-2">Column details are not stored for this file. They appear for files imported with this version.</p>;
  return <div className="space-y-4 text-sm"><p>Read as {r.format}. {nf(r.mappedRows)} of {nf(r.totalRecords)} rows.</p><p className="text-ink-2">Horizontal location: {typeof r.sideConvention === "string" ? r.sideConvention : JSON.stringify(r.sideConvention)}.</p><table className="tbl"><thead><tr><th scope="col">Used for</th><th className="l">Column in the file</th></tr></thead><tbody>{Object.entries(r.mapping.mapped).map(([k, v]) => <tr key={k}><td>{k}</td><td className="l">{v}</td></tr>)}</tbody></table></div>;
}

// ---------------------------------------------------------------------------
const CMP: MetricId[] = ["pa", "swing", "chase", "whiff", "ops"];
function PlayersTab() {
  const { db, sources, user, setIdentity, updateUser, progress } = useData();
  const id = user.identity;
  const key = sources.length;
  const load = useMemo(() => (db && key ? () => loadOverlap(db, sources) : null), [db, sources, key]);
  const over = useTask(load);
  const list = useMemo(() => (over.data ? suggestDuplicates(sources, id, over.data) : null), [sources, id, over.data]);
  const [manual, setManual] = useState<[string, string]>(["", ""]);
  const byKey = new Map(sources.map((s) => [refKey(s), s]));
  const opts = [...byKey].sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([value, s]) => ({ value, label: `${s.name}${s.team ? ` (${s.team})` : ""}, ${s.pas} PA` }));
  const active = id.merges.filter((m) => !m.reversedAt), undone = id.merges.filter((m) => m.reversedAt);
  const a = byKey.get(manual[0]), b = byKey.get(manual[1]);
  return (
    <div className="space-y-5">
      <Section title="Possible duplicates" sub="Spellings that may be one hitter. Nothing changes until you approve it, and every merge can be undone.">
        {progress ? <p role="status" className="pb-3 text-sm">{progress}…</p> : null}
        {over.error ? <ErrorNote error={over.error} /> : !list ? <Skeleton className="h-40" /> : list.length ? <ul className="divide-y divide-line">{list.map((s) => <Suggestion key={s.key} s={s} busy={Boolean(progress)} merge={(name, m) => void setIdentity(addMerge(id, name, m))} reject={() => updateUser((u) => ({ ...u, identity: markDifferent(u.identity, s.key) }))} />)}</ul> : <p className="text-ink-2">No likely duplicates left to review.</p>}
      </Section>
      <div className="grid gap-5 xl:grid-cols-2">
        <Section title="Merged players">
          {active.length ? <ul className="divide-y divide-line">{active.map((m) => <li key={m.id} className="flex items-center justify-between gap-3 py-2.5"><span><strong className="font-medium">{displayName(m.canonicalName)}</strong><span className="block text-sm text-ink-2">{m.members.map((x) => x.name).join(" + ")}, merged {fmtDate(m.createdAt)}</span></span><Button size="sm" disabled={Boolean(progress)} onClick={() => void setIdentity(reverseMerge(id, m.id))}>Undo merge</Button></li>)}</ul> : <p className="text-ink-2">None yet.</p>}
          {undone.length ? <p className="pt-3 text-sm text-ink-3">Undone: {undone.map((m) => displayName(m.canonicalName)).join(", ")}</p> : null}
          {id.notDuplicates.length ? <p className="pt-3 text-sm text-ink-3">{id.notDuplicates.length} pair{id.notDuplicates.length > 1 ? "s" : ""} marked as different people. <button type="button" className="text-accent hover:underline" onClick={() => updateUser((u) => ({ ...u, identity: { ...u.identity, notDuplicates: [] } }))}>Review them again</button></p> : null}
        </Section>
        <Section title="Merge two names yourself" sub="For spellings the list above did not catch">
          <div className="grid gap-2 sm:grid-cols-2">{([0, 1] as const).map((i) => <Select key={i} label={i ? "Second name" : "First name"} value={manual[i]} onChange={(v) => setManual((m) => (i ? [m[0], v] : [v, m[1]]))} options={[{ value: "", label: i ? "Second name" : "First name" }, ...opts]} />)}</div>
          {a && b && refKey(a) !== refKey(b) ? <div className="pt-3"><SideBySide a={a} b={b} /><div className="flex flex-wrap gap-2 pt-3">{[a, b].map((x) => <Button key={refKey(x)} variant="primary" disabled={Boolean(progress)} onClick={() => { void setIdentity(addMerge(id, x.name, [a, b])); setManual(["", ""]); }}>Merge as {displayName(x.name)}</Button>)}</div>{a.team !== b.team ? <p className="pt-2 text-sm text-warn">These names are on different teams.</p> : null}</div> : null}
        </Section>
      </div>
    </div>
  );
}
function Suggestion({ s, merge, reject, busy }: { s: DuplicateSuggestion; merge: (name: string, m: PlayerRef[]) => void; reject: () => void; busy: boolean }) {
  return (
    <li className="space-y-3 py-4 first:pt-0">
      <div className="flex flex-wrap items-center gap-2"><strong className="font-semibold">{s.a.name}</strong><span className="text-ink-3">and</span><strong className="font-semibold">{s.b.name}</strong><Tag tone={s.confidence === "Strong" ? "accent" : s.confidence === "Possible" ? "neutral" : "warn"}>{s.confidence} match</Tag></div>
      <SideBySide a={s.a} b={s.b} />
      <div className="text-sm"><p className="text-ink-2">{s.reasons.join(". ")}.</p>{s.cautions.map((c) => <p key={c} className="text-warn">{c}.</p>)}</div>
      <div className="flex flex-wrap gap-2">{[s.a, s.b].map((x) => <Button key={x.name} size="sm" disabled={busy} onClick={() => merge(x.name, [s.a, s.b])}>Same player, use {displayName(x.name)}</Button>)}<Button size="sm" variant="ghost" onClick={reject}>Different people</Button></div>
    </li>
  );
}
function SideBySide({ a, b }: { a: PlayerSource; b: PlayerSource }) {
  const q = useQuery(`SELECT batter_source_name AS n, coalesce(batter_team, '') AS t, ${metricCols(CMP)}, count(DISTINCT game_id) AS games FROM enriched_pitches WHERE batter_source_name IN (${sqlStr(a.name)}, ${sqlStr(b.name)}) GROUP BY 1, 2`);
  const row = (x: PlayerSource) => q.data?.find((r) => r.n === x.name && r.t === x.team);
  const line = (l: string, f: (x: PlayerSource) => ReactNode) => <tr key={l}><td className="text-ink-2">{l}</td><td className="l">{f(a)}</td><td className="l">{f(b)}</td></tr>;
  return <div className="overflow-x-auto"><table className="tbl max-w-3xl"><thead><tr><th scope="col" /><th className="l">{a.name}</th><th className="l">{b.name}</th></tr></thead><tbody>
    {line("Dates", (x) => `${fmtDate(x.first)} to ${fmtDate(x.last)}`)}{line("Games, pitches", (x) => `${x.games}, ${nf(x.pitches)}`)}{line("Bats", (x) => x.sides.join(" and ") || "Unknown")}{line("Player ID in files", (x) => x.ids.join(", ") || "None")}{CMP.map((m) => line(METRICS[m].name, (x) => { const v = readMetric(row(x), m); return m === "ops" ? fmtMetric(v).split(" ")[0] : fmtMetric(v); }))}
  </tbody></table></div>;
}

// ---------------------------------------------------------------------------
const CATS = ["Conference", "Non-conference", "Postseason", "Scrimmage", "Exhibition", "Practice"];
function GamesTab() {
  const { summary, user, updateUser, ctx } = useData();
  const [sel, setSel] = useState<string[]>([]);
  const [cat, setCat] = useState("");
  const [p, setP] = useState({ name: "", from: "", to: "" });
  const toggle = useCallback((id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])), []);
  if (!summary) return <Empty title="No games yet" />;
  const games = [...summary.gameList].reverse();
  const cats = [...new Set([...CATS, ...Object.values(user.gameTags)])];
  const apply = (c: string) => { updateUser((u) => { const t = { ...u.gameTags }; for (const id of sel) if (c) t[id] = c; else delete t[id]; return { ...u, gameTags: t }; }); setSel([]); };
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
      <Section flush title="Games" sub="The files do not say which games were official. Label them here, then filter by category." actions={sel.length ? <><span className="num text-sm text-ink-2">{sel.length} selected</span><Select label="Category" value="" onChange={(c) => c && apply(c)} options={[{ value: "", label: "Label as…" }, ...cats.map((c) => ({ value: c, label: c }))]} /><input className={`${inputCls} w-36`} placeholder="New category" aria-label="New category" value={cat} maxLength={40} onChange={(e) => setCat(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && cat.trim()) { apply(cat.trim()); setCat(""); } }} /><Button variant="ghost" onClick={() => apply("")}>Remove label</Button></> : null}>
        <div className="max-h-[70vh] overflow-auto border-t border-line"><table className="tbl"><thead><tr><th scope="col"><Check checked={sel.length === games.length} onChange={(on) => setSel(on ? games.map((g) => g.game_id) : [])}>Date</Check></th><th className="l">Game</th><th className="l">Batting teams</th><th>Pitches</th><th className="l">Category</th></tr></thead><tbody>{games.map((g) => <tr key={g.game_id}><td><Check checked={sel.includes(g.game_id)} onChange={() => toggle(g.game_id)}>{fmtDate(g.game_date)}</Check></td><td className="l">{g.game_id}</td><td className="l">{g.teams.join(", ") || "Unknown"}{g.intrasquad ? <span className="text-ink-3"> (one team against itself)</span> : null}</td><td>{nf(g.pitches)}</td><td className="l">{user.gameTags[g.game_id] ?? <span className="text-ink-3">None</span>}</td></tr>)}</tbody></table></div>
      </Section>
      <Section title="Periods" sub="Named date ranges for the filter bar">
        <ul className="num divide-y divide-line text-sm">{ctx.seasons.map((s) => <li key={s.id} className="py-2">{s.label}<span className="text-ink-3">, {s.games} games, from the dates in your files</span></li>)}{user.periods.map((x) => <li key={x.id} className="flex items-center justify-between gap-2 py-1.5"><span>{x.name}<span className="text-ink-3">, {fmtDate(x.from)} to {fmtDate(x.to)}</span></span><Button size="sm" variant="ghost" aria-label={`Delete ${x.name}`} onClick={() => updateUser((u) => ({ ...u, periods: u.periods.filter((y) => y.id !== x.id) }))}><Trash2 /></Button></li>)}</ul>
        <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); if (!p.name.trim() || !p.from || !p.to || p.from > p.to) return; updateUser((u) => ({ ...u, periods: [...u.periods, { id: crypto.randomUUID(), name: p.name.trim(), from: p.from, to: p.to }] })); setP({ name: "", from: "", to: "" }); }}><input className={`${inputCls} w-full`} placeholder="Name, for example Conference play" aria-label="Period name" maxLength={60} value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /><div className="flex gap-2"><input type="date" aria-label="From" className={`${inputCls} w-full`} value={p.from} onChange={(e) => setP({ ...p, from: e.target.value })} /><input type="date" aria-label="To" className={`${inputCls} w-full`} value={p.to} onChange={(e) => setP({ ...p, to: e.target.value })} /></div><Button type="submit" disabled={!p.name.trim() || !p.from || !p.to || p.from > p.to}>Add period</Button></form>
      </Section>
    </div>
  );
}
