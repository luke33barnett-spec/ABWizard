"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Columns3, Download } from "lucide-react";
import { useData } from "@/components/providers/DataProvider";
import { Button, Check, ErrorNote, Pop, Segmented, Select, Skeleton } from "@/components/ui";
import { Diff, gap, Term, Val } from "@/components/ui/metric";
import { saveBlob } from "@/components/viz/png";
import { useQuery } from "@/hooks/useQuery";
import { displayName, hitterHref } from "@/lib/baseball";
import { diffFill } from "@/lib/color";
import { matesOf, type RosterRow } from "@/lib/profile";
import { ALL_COLUMNS, column, PRESETS, rosterCsv, situationalIndex, situationalSql, type ColumnDef } from "@/lib/roster-columns";
import { describeFilter } from "@/lib/stats/filters";
import { enough, METRICS, readMetric, sumRows, METRIC_IDS, type MetricValue } from "@/lib/stats/registry";
import { cn } from "@/lib/utils";

export function RosterTable({ roster, selected, onSelect }: { roster: RosterRow[]; selected: string[]; onSelect: (n: string) => void }) {
  const { user, updateUser, filters, filter, where, teamLabel, periodText } = useData();
  const [preset, setPreset] = useState("overview");
  const [sort, setSort] = useState<{ key: string; desc: boolean }>({ key: "pa", desc: true });
  const [samples, setSamples] = useState(true);
  const [detail, setDetail] = useState(false);
  const [all, setAll] = useState(false);
  const keys = preset === "custom" ? (user.rosterColumns ?? PRESETS[0].cols) : PRESETS.find((p) => p.id === preset)!.cols;
  const cols = keys.map(column).filter((c): c is ColumnDef => c !== null);
  const sitQ = useQuery(cols.some((c) => c.situation) ? situationalSql(where) : null);
  const sit = useMemo(() => situationalIndex(sitQ.data), [sitQ.data]);
  const team = useMemo(() => sumRows(roster, METRIC_IDS), [roster]);
  const value = (r: RosterRow, c: ColumnDef): MetricValue | null => (c.situation ? sit(r.batter_name, c) : readMetric(r, c.metric));
  const teamValue = (c: ColumnDef) => (c.situation ? sit(null, c) : readMetric(team, c.metric));
  const shown = all ? roster : roster.filter((r) => r.overall_pa >= filters.minPA);
  const sc = cols.find((c) => c.key === sort.key);
  const rows = [...shown].sort((a, b) => {
    if (sort.key === "name") return (sort.desc ? -1 : 1) * a.batter_name.localeCompare(b.batter_name);
    const x = sc ? value(a, sc)?.value ?? null : a.overall_pa, y = sc ? value(b, sc)?.value ?? null : b.overall_pa;
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; // blanks always last
    return (sort.desc ? y - x : x - y) || a.batter_name.localeCompare(b.batter_name);
  });
  const head = (key: string, label: React.ReactNode, title: string) => {
    const on = sort.key === key;
    return (
      <th key={key} aria-sort={on ? (sort.desc ? "descending" : "ascending") : "none"} scope="col">
        <button type="button" title={`Sort by ${title}`} onClick={() => setSort({ key, desc: on ? !sort.desc : key !== "name" })} className={cn("inline-flex items-center gap-1 hover:text-ink", on && "text-ink")}>
          {label}{on ? sort.desc ? <ArrowDown className="size-3.5" aria-hidden /> : <ArrowUp className="size-3.5" aria-hidden /> : null}
        </button>
      </th>
    );
  };
  const setCols = (c: string[]) => { updateUser((u) => ({ ...u, rosterColumns: c })); setPreset("custom"); };
  const move = (i: number, d: number) => { const c = [...keys]; [c[i], c[i + d]] = [c[i + d], c[i]]; setCols(c); };
  const hidden = roster.length - roster.filter((r) => r.overall_pa >= filters.minPA).length;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 px-4 pb-3 sm:px-5">
        <Select label="Columns" showLabel value={preset} onChange={setPreset} options={[...PRESETS.map((p) => ({ value: p.id, label: p.label })), { value: "custom", label: "Custom" }]} />
        <Pop className="w-96" trigger={<Button><Columns3 aria-hidden /> Edit columns</Button>}>
          <p className="font-medium">Shown, in order</p>
          <ul className="mt-1 divide-y divide-line">{cols.map((c, i) => (
            <li key={c.key} className="flex items-center gap-1 py-1"><span className="flex-1 truncate" title={c.title}>{c.label}</span>
              <Button size="sm" variant="ghost" aria-label={`Move ${c.label} left`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp /></Button>
              <Button size="sm" variant="ghost" aria-label={`Move ${c.label} right`} disabled={i === cols.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
              <Button size="sm" variant="ghost" onClick={() => setCols(keys.filter((k) => k !== c.key))}>Hide</Button></li>))}</ul>
          {ALL_COLUMNS.map((g) => <details key={g.group} className="mt-2"><summary className="font-medium">{g.group}</summary><div className="mt-1 space-y-1">{g.keys.map((k) => <div key={k}><Check checked={keys.includes(k)} onChange={(on) => setCols(on ? [...keys, k] : keys.filter((x) => x !== k))}>{column(k)!.title}</Check></div>)}</div></details>)}
          <p className="mt-3 text-[13px] text-ink-3">Changes are saved as your Custom view.</p>
        </Pop>
        <Segmented label="Density" value={detail ? "detailed" : "compact"} onChange={(v) => setDetail(v === "detailed")} options={[{ value: "compact", label: "Compact" }, { value: "detailed", label: "Detailed" }]} />
        <Check checked={samples} onChange={setSamples}>Show fractions</Check>
        {hidden ? <Check checked={all} onChange={setAll}>Include {hidden} under {filters.minPA} PA</Check> : null}
        <Button className="ml-auto" onClick={() => saveBlob(new Blob([rosterCsv(rows, cols, value, [teamLabel, periodText, ...describeFilter({ ...filter, dateFrom: undefined, dateTo: undefined, lastPA: undefined, lastGames: undefined }).map((d) => d.label)].join("; "))], { type: "text/csv" }), `abwizard-${preset}.csv`)}><Download aria-hidden /> Export CSV</Button>
      </div>
      {sitQ.error ? <ErrorNote error={sitQ.error} retry={sitQ.retry} /> : null}
      {sitQ.loading ? <Skeleton className="mx-5 h-64" /> : (
        <div className="max-h-[78vh] overflow-auto border-t border-line">
          <table className="tbl pin">
            <thead><tr>{head("name", "Hitter", "name")}{cols.map((c) => head(c.key, c.label, c.title))}</tr></thead>
            <tbody>
              {rows.map((r) => {
                return (
                  <tr key={r.batter_name}>
                    <td>
                      <span className="flex items-center gap-2.5"><input type="checkbox" className="size-4" checked={selected.includes(r.batter_name)} onChange={() => onSelect(r.batter_name)} aria-label={`Select ${displayName(r.batter_name)} to compare`} />
                        <Link href={hitterHref(r.batter_name)} className="font-medium hover:underline">{displayName(r.batter_name)}</Link>
                        <span className="text-[13px] text-ink-3" title={r.side === "S" ? "Switch hitter" : r.side === "R" ? "Bats right" : r.side === "L" ? "Bats left" : ""}>{r.side}</span></span>
                    </td>
                    {cols.map((c) => {
                      const v = value(r, c);
                      if (!v) return <td key={c.key}>—</td>;
                      const mates = c.situation ? null : readMetric(matesOf(roster, r.batter_name, [c.metric]), c.metric);
                      const d = mates && METRICS[c.metric].kind !== "count" ? gap(v, mates) : null;
                      const tint = d !== null && enough(v) && METRICS[c.metric].direction !== "neutral" && METRICS[c.metric].kind !== "max";
                      return (
                        <td key={c.key} style={tint ? { backgroundImage: `linear-gradient(color-mix(in oklab, ${diffFill(c.metric, d)} 55%, transparent) 0 0)` } : undefined}>
                          <Val v={v} sample={samples} stack={detail} />{detail && d !== null ? <span className="block text-[12px] leading-tight"><Diff id={c.metric} diff={d} /></span> : null}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr className="font-medium"><td className="border-t border-line-strong">All {roster.length} hitters</td>{cols.map((c) => { const v = teamValue(c); return <td key={c.key} className="border-t border-line-strong">{v ? <Val v={v} sample={samples} stack={detail} /> : "—"}</td>; })}</tr></tfoot>
          </table>
        </div>
      )}
      <p className="px-4 py-3 text-[13px] text-ink-3 sm:px-5">Shading compares each hitter with his teammates: green is better for the hitter, red is worse, and stronger color is a bigger gap. Swing rate and other descriptive columns are never shaded. Italic values are small samples. {cols.length ? <>Definitions: {cols.filter((c) => !c.situation).slice(0, 12).map((c, i) => <span key={c.key}>{i ? ", " : ""}<Term id={c.metric} /></span>)}.</> : null}</p>
    </div>
  );
}
