"use client";

import { useRouter } from "next/navigation";
import { useId, useMemo, useRef, useState } from "react";
import { Bookmark, CornerDownLeft } from "lucide-react";
import { AnswerView } from "@/components/ask/AnswerView";
import { BLANK, Builder } from "@/components/ask/Builder";
import { useData } from "@/components/providers/DataProvider";
import { PlayerPicker } from "@/components/shell/PlayerPicker";
import { Button, ErrorNote, PageHead, Pop, Section, Skeleton, Tag } from "@/components/ui";
import { answerQuestion, type Answer } from "@/lib/ask/engine";
import { parseQuestion } from "@/lib/ask/parse";
import type { AskQuery, ParseOutcome } from "@/lib/ask/types";
import { displayName } from "@/lib/baseball";
import { describeFilter, type PitchFilter } from "@/lib/stats/filters";
import { METRIC_IDS, METRICS } from "@/lib/stats/registry";
import { cn } from "@/lib/utils";

interface Turn { id: number; text: string; outcome: ParseOutcome | null; answer: Answer | null; error: string | null }

export function AskPage({ embedded, hitter }: { embedded?: boolean; hitter?: string | null }) {
  const { filter, filters, periodText, teamLabel, hitters, run, askEnv, user, updateUser } = useData();
  const router = useRouter();
  const [text, setText] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [prev, setPrev] = useState<AskQuery | null>(null);
  const [draft, setDraft] = useState<AskQuery>(BLANK);
  const [busy, setBusy] = useState(false);
  const [he, setHe] = useState<string | null>(null);
  const [focus, setFocus] = useState(false);
  const [at, setAt] = useState(-1);
  const [pop, setPop] = useState(0);
  const seq = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const selected = he ?? hitter ?? user.recents.find((r) => hitters.some((h) => h.name === r)) ?? null;
  const star = displayName(selected ?? hitters.find((h) => h.ours)?.name ?? hitters[0]?.name);
  const examples = useMemo(() => {
    const [a, b] = hitters.filter((h) => h.ours).slice(0, 2).map((h) => displayName(h.name));
    return [
      "Who has the lowest chase rate with at least 100 PA?", `What pitch makes ${star} freeze the most with two strikes?`, `What is ${star}'s whiff rate against sliders?`, "Who has the highest two-strike contact rate?",
      ...(b ? [`Compare ${a} and ${b} against left-handed pitching`] : []), "Which hitters chase breaking balls below the zone most often?", `What happens to ${star}'s approach with two strikes?`, "Who has improved their chase rate over the last 50 PA?",
      `What sequences produce the most whiffs for ${star}?`, "Show me every strikeout looking on a fastball", "Which hitters have high hard-hit rates but low contact rates?", "Compare fall to spring", "What is the difference between freeze rate and chase rate?", `Scouting report for ${star}`,
    ];
  }, [hitters, star]);

  const exec = async (label: string, query: AskQuery, outcome: ParseOutcome | null) => {
    const id = ++seq.current;
    setBusy(true);
    const turn: Turn = { id, text: label, outcome, answer: null, error: null };
    try {
      turn.answer = await answerQuestion(query, { run, base: filter, baseLabel: periodText, teamLabel, minPA: filters.minPA, minN: filters.minN, teamPlayers: hitters.filter((h) => filters.team === "ALL" || h.team === filters.team).map((h) => h.name) });
      setPrev(turn.answer.query);
      // "He" in the next question is whoever this answer was about.
      const about = turn.answer.query.players[0] ?? (turn.answer.query.intent === "leaderboard" ? turn.answer.table?.rows[0]?.hitter : undefined);
      if (about) setHe(about);
      setDraft(turn.answer.query);
    } catch (e) {
      turn.error = e instanceof Error ? e.message : String(e);
    }
    if (seq.current !== id) return; // a newer question replaced this one
    setTurns((t) => [turn, ...t].slice(0, 20));
    setBusy(false);
  };
  const ask = (raw: string) => {
    const t = raw.trim();
    if (!t) return;
    setText("");
    setFocus(false);
    setAt(-1);
    updateUser((u) => ({ ...u, recentQuestions: [t, ...u.recentQuestions.filter((x) => x !== t)].slice(0, 20) }));
    const o = parseQuestion(t, askEnv(selected), { previous: prev });
    if (o.status === "ok") void exec(t, o.query, o);
    else {
      seq.current++;
      setBusy(false);
      setTurns((x) => [{ id: seq.current, text: t, outcome: o, answer: null, error: null }, ...x].slice(0, 20));
      setDraft({ ...BLANK, ...o.partial, metrics: o.partial.metrics?.length ? o.partial.metrics : BLANK.metrics, filter: o.partial.filter ?? {}, players: o.partial.players ?? [] });
    }
  };
  const reset = () => { setPrev(null); setTurns([]); setDraft(BLANK); input.current?.focus(); };

  // Autocomplete: recent and example questions containing the words, then names and statistics for the last word typed.
  const options = useMemo(() => {
    const q = text.trim().toLowerCase();
    const pool = [...new Set([...user.savedQuestions.map((s) => s.text), ...user.recentQuestions, ...examples])];
    if (!q) return pool.slice(0, 7).map((v) => ({ v, kind: "ask" as const }));
    const full = pool.filter((p) => q.split(/\s+/).every((w) => p.toLowerCase().includes(w))).slice(0, 5).map((v) => ({ v, kind: "ask" as const }));
    const word = text.match(/[\w'-]+$/)?.[0] ?? "";
    const fill = word.length < 2 ? [] : [
      ...hitters.map((h) => displayName(h.name)).filter((n) => n.toLowerCase().split(" ").some((p) => p.startsWith(word.toLowerCase()))).slice(0, 4),
      ...METRIC_IDS.map((m) => METRICS[m].name.toLowerCase()).filter((n) => n.startsWith(word.toLowerCase())).slice(0, 3),
    ].map((w) => ({ v: `${text.slice(0, text.length - word.length)}${w} `, kind: "word" as const, show: w }));
    return [...full, ...fill];
  }, [text, user.savedQuestions, user.recentQuestions, examples, hitters]);
  const choose = (o: (typeof options)[number]) => { if (o.kind === "ask") ask(o.v); else { setText(o.v); setAt(-1); input.current?.focus(); } };
  const cur = turns[0];
  const saved = cur && user.savedQuestions.some((s) => s.text === cur.text);
  const follow: string[] = prev ? [...prev.players.map(displayName), ...prev.metrics.slice(0, 3).map((m) => METRICS[m].name), ...describeFilter(prev.filter as PitchFilter).map((d) => d.label)] : [];

  return (
    <div className="space-y-5">
      {embedded ? null : <PageHead title="Ask ABWizard" sub="Type a question or build one. Every answer comes from your imported pitches, on this computer." />}
      <div className={cn("grid gap-5", !embedded && "xl:grid-cols-[minmax(0,1fr)_380px]")}>
        <div className="min-w-0 space-y-4">
          <form className="relative" onSubmit={(e) => { e.preventDefault(); if (at >= 0 && focus && options[at]) choose(options[at]); else ask(text); }}>
            <input ref={input} autoFocus={!embedded} value={text} maxLength={400} onChange={(e) => { setText(e.target.value); setFocus(true); setAt(-1); }} onFocus={() => setFocus(true)} onBlur={() => setTimeout(() => setFocus(false), 150)}
              role="combobox" aria-expanded={focus && options.length > 0} aria-controls={listId} aria-activedescendant={at >= 0 ? `${listId}${at}` : undefined} aria-autocomplete="list" aria-label="Your question" autoComplete="off"
              onKeyDown={(e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setFocus(true); setAt((i) => { const n = options.length; return n ? (i + (e.key === "ArrowDown" ? 1 : -1) + n + 1) % (n + 1) === n ? -1 : (i + (e.key === "ArrowDown" ? 1 : -1) + n + 1) % (n + 1) : -1; }); } else if (e.key === "Escape") { setFocus(false); setAt(-1); } }}
              placeholder={prev ? "Ask a follow-up, or something new" : `What pitch makes ${star} freeze the most with two strikes?`} className="h-13 w-full rounded-lg border border-line-strong bg-surface pl-4 pr-24 text-lg placeholder:text-ink-3" />
            <Button type="submit" variant="primary" className="absolute right-2 top-2" disabled={!text.trim() && at < 0}>Ask <CornerDownLeft aria-hidden /></Button>
            {focus && options.length ? <ul id={listId} role="listbox" aria-label="Suggestions" className="absolute inset-x-0 top-full z-30 mt-1 max-h-96 overflow-y-auto rounded-lg border border-line-strong bg-surface p-1 shadow-xl">{options.map((o, i) => <li key={o.v} id={`${listId}${i}`} role="option" aria-selected={i === at} onMouseDown={(e) => { e.preventDefault(); choose(o); }} onMouseEnter={() => setAt(i)} className={cn("cursor-pointer rounded px-3 py-2", i === at && "bg-surface-2")}>{o.kind === "word" ? <><span className="text-ink-3">Complete: </span>{o.show}</> : o.v}</li>)}</ul> : null}
          </form>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-ink-2">
            <Pop key={pop} trigger={<button type="button" className="hover:text-ink">“He” means <strong className="font-medium text-ink underline decoration-dotted underline-offset-4">{selected ? displayName(selected) : "no one yet"}</strong></button>}><PlayerPicker autoFocus onPick={(n) => { setHe(n); setPop((x) => x + 1); }} /></Pop>
            {prev ? <><span className="text-ink-3">Follow-ups keep</span>{follow.slice(0, 8).map((x) => <Tag key={x} tone="accent">{x}</Tag>)}<Button size="sm" variant="ghost" onClick={reset}>Start over</Button></> : null}
          </div>
          {busy ? <Skeleton className="h-56" /> : cur ? (
            <Section>
              <div className="mb-4 flex items-start justify-between gap-3 border-b border-line pb-3"><p className="text-ink-2">{cur.text}</p><Button size="sm" variant="ghost" aria-pressed={saved} onClick={() => updateUser((u) => ({ ...u, savedQuestions: saved ? u.savedQuestions.filter((s) => s.text !== cur.text) : [{ text: cur.text, at: new Date().toISOString() }, ...u.savedQuestions] }))}><Bookmark className={saved ? "fill-accent text-accent" : undefined} aria-hidden />{saved ? "Saved" : "Save"}</Button></div>
              {cur.error ? <ErrorNote error={cur.error} /> : cur.answer ? <>{cur.outcome?.status === "ok" && cur.outcome.notes.length ? <p className="mb-3 text-sm text-warn">{cur.outcome.notes.join(" ")}</p> : null}<AnswerView key={cur.id} a={cur.answer} onAsk={ask} />{cur.answer.query.intent === "summary" && cur.answer.query.players[0] ? <Button variant="primary" className="mt-4" onClick={() => router.push(`/reports?h=${encodeURIComponent(cur.answer!.query.players[0])}`)}>Open the printable report</Button> : null}</> : cur.outcome && cur.outcome.status !== "ok" ? (
                <div className="space-y-3"><p className="max-w-[70ch] text-lg">{cur.outcome.prompt}</p><div className="flex flex-wrap gap-2">{cur.outcome.options.map((o) => <Button key={o.label + o.question} onClick={() => ask(o.question)}>{o.label}</Button>)}</div>{embedded ? null : <p className="text-sm text-ink-3">The parts I understood are filled in under Build a question.</p>}</div>
              ) : null}
            </Section>
          ) : (
            <Section title="Try one of these"><ul className="grid gap-x-8 md:grid-cols-2">{examples.map((x) => <li key={x} className="border-b border-line"><button type="button" onClick={() => ask(x)} className="w-full py-2.5 text-left hover:text-accent">{x}</button></li>)}</ul></Section>
          )}
          {turns.length > 1 ? <Section title="Earlier in this session"><ul className="divide-y divide-line">{turns.slice(1).map((t) => <li key={t.id} className="py-2"><button type="button" onClick={() => ask(t.text)} className="text-left hover:underline">{t.text}</button>{t.answer ? <p className="num truncate text-sm text-ink-2">{t.answer.headline}</p> : null}</li>)}</ul></Section> : null}
        </div>
        {embedded ? null : (
          <aside className="space-y-5">
            <Section title="Build a question"><Builder value={draft} onChange={setDraft} onRun={() => void exec(describeQuery(draft), draft, null)} /></Section>
            {user.savedQuestions.length ? <Questions title="Saved" list={user.savedQuestions.map((s) => s.text)} ask={ask} remove={(t) => updateUser((u) => ({ ...u, savedQuestions: u.savedQuestions.filter((s) => s.text !== t) }))} /> : null}
            {user.recentQuestions.length ? <Questions title="Recent" list={user.recentQuestions.slice(0, 8)} ask={ask} remove={(t) => updateUser((u) => ({ ...u, recentQuestions: u.recentQuestions.filter((s) => s !== t) }))} /> : null}
          </aside>
        )}
      </div>
    </div>
  );
}
function Questions({ title, list, ask, remove }: { title: string; list: string[]; ask: (t: string) => void; remove: (t: string) => void }) {
  return <Section title={title}><ul className="divide-y divide-line">{list.map((t) => <li key={t} className="flex items-start gap-2 py-1.5"><button type="button" className="flex-1 text-left text-sm hover:text-accent" onClick={() => ask(t)}>{t}</button><button type="button" className="px-1 text-ink-3 hover:text-ink" aria-label={`Remove ${t}`} onClick={() => remove(t)}>×</button></li>)}</ul></Section>;
}
function describeQuery(q: AskQuery): string {
  return [q.players.map(displayName).join(" and ") || "Team", q.metrics.map((m) => METRICS[m].name).join(", "), ...describeFilter(q.filter).map((d) => d.label)].filter(Boolean).join(" · ");
}
