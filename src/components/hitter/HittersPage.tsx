"use client";

import Link from "next/link";
import { useState } from "react";
import { Star } from "lucide-react";
import { useData } from "@/components/providers/DataProvider";
import { Empty, ErrorNote, inputCls, PageHead, Section, Skeleton } from "@/components/ui";
import { Val } from "@/components/ui/metric";
import { useRoster } from "@/hooks/useQuery";
import { displayName, fmtDate, hitterHref } from "@/lib/baseball";
import type { RosterRow } from "@/lib/profile";
import { METRICS, readMetric, type MetricId } from "@/lib/stats/registry";

const M: MetricId[] = ["ops", "chase", "whiff", "hard_hit"];
export function HittersPage() {
  const { user, updateUser, periodText } = useData();
  const { roster, error, retry } = useRoster();
  const [q, setQ] = useState("");
  if (error) return <ErrorNote error={error} retry={retry} />;
  const list = roster?.filter((r) => displayName(r.batter_name).toLowerCase().includes(q.trim().toLowerCase())) ?? [];
  const pick = (names: string[]) => names.map((n) => list.find((r) => r.batter_name === n)).filter((r): r is RosterRow => Boolean(r));
  const fav = pick(user.favorites), rec = pick(user.recents).filter((r) => !fav.includes(r)).slice(0, 5);
  const rest = list.filter((r) => !fav.includes(r) && !rec.includes(r)).sort((a, b) => a.batter_name.localeCompare(b.batter_name));
  const table = (title: string, rows: RosterRow[]) => rows.length ? (
    <Section flush title={title}><div className="overflow-x-auto border-t border-line"><table className="tbl pin table-fixed min-w-[760px]"><colgroup><col className="w-[260px]" /><col className="w-[70px]" /><col /><col /><col /><col /><col className="w-[130px]" /></colgroup><thead><tr><th scope="col">Hitter</th><th>PA</th>{M.map((m) => <th key={m} title={METRICS[m].name}>{METRICS[m].abbr}</th>)}<th>Last seen</th></tr></thead><tbody>
      {rows.map((r) => { const on = user.favorites.includes(r.batter_name); return <tr key={r.batter_name}><td><span className="flex items-center gap-2"><button type="button" aria-label={`${on ? "Remove" : "Add"} ${displayName(r.batter_name)} ${on ? "from" : "to"} favorites`} aria-pressed={on} onClick={() => updateUser((u) => ({ ...u, favorites: on ? u.favorites.filter((x) => x !== r.batter_name) : [...u.favorites, r.batter_name] }))}><Star className={on ? "size-4 fill-warn text-warn" : "size-4 text-ink-3 hover:text-ink"} /></button><Link className="truncate font-medium hover:underline" href={hitterHref(r.batter_name)}>{displayName(r.batter_name)}</Link><span className="text-[13px] text-ink-3">{r.side}</span></span></td><td>{r.overall_pa}</td>{M.map((m) => <td key={m}><Val v={readMetric(r, m)} sample={m !== "ops"} /></td>)}<td className="text-ink-2">{fmtDate(r.last_date)}</td></tr>; })}
    </tbody></table></div></Section>
  ) : null;
  return (
    <div className="space-y-5">
      <PageHead title="Hitters" sub={periodText} actions={<input className={`${inputCls} w-64`} placeholder="Filter by name" aria-label="Filter by name" value={q} onChange={(e) => setQ(e.target.value)} />} />
      {!roster ? <Skeleton className="h-96" /> : !list.length ? <Empty title="No hitters match">Clear the name or reset the filters.</Empty> : <>{table("Favorites", fav)}{table("Recently viewed", rec)}{table(fav.length || rec.length ? "Everyone else" : "All hitters", rest)}</>}
    </div>
  );
}
