"use client";

import { useState } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { useData } from "@/components/providers/DataProvider";
import { Button, Check, inputCls, Pop, Select } from "@/components/ui";
import { useQuery } from "@/hooks/useQuery";
import { OUR_TEAM_CODE, PITCH_TYPE_NAME, PITCH_TYPES } from "@/lib/baseball";
import { DEFAULT_FILTERS, type GlobalFilters, type PeriodChoice } from "@/lib/periods";
import { cn } from "@/lib/utils";

const enc = (p: PeriodChoice) => (p.kind === "season" || p.kind === "custom" ? `${p.kind}:${p.id}` : p.kind === "lastPA" || p.kind === "lastGames" ? `${p.kind}:${p.n}` : p.kind);
function dec(v: string, cur: PeriodChoice): PeriodChoice {
  const [k, x] = v.split(/:(.*)/);
  if (k === "season" || k === "custom") return { kind: k, id: x };
  if (k === "lastPA" || k === "lastGames") return { kind: k, n: Number(x) };
  if (k === "range") return cur.kind === "range" ? cur : { kind: "range", from: null, to: null };
  return { kind: "all" };
}
const SEVEN = (f: GlobalFilters) => [f.team !== DEFAULT_FILTERS.team, f.period.kind !== "all", f.pitcherHand !== "ALL", f.pitch !== "ALL", f.categories.length > 0, f.minPA !== DEFAULT_FILTERS.minPA, f.minN !== DEFAULT_FILTERS.minN];

export function PeriodSelect({ value, onChange, label = "Dates", className }: { value: PeriodChoice; onChange: (p: PeriodChoice) => void; label?: string; className?: string }) {
  const { ctx } = useData();
  const n = (kind: "lastPA" | "lastGames", v: number) => ({ value: `${kind}:${v}`, label: kind === "lastPA" ? `Each hitter’s last ${v} PA` : `Each hitter’s last ${v} games`, group: "Recent" });
  const opts = [
    { value: "all", label: ctx.seasons.length > 1 ? `All data (${ctx.seasons.map((s) => s.label).join(" + ")})` : "All data" },
    ...ctx.seasons.map((s) => ({ value: `season:${s.id}`, label: s.label, group: "Seasons" })),
    ...ctx.customPeriods.map((c) => ({ value: `custom:${c.id}`, label: c.name, group: "Your periods" })),
    n("lastGames", 5), n("lastGames", 10), n("lastPA", 25), n("lastPA", 50), n("lastPA", 100),
    { value: "range", label: "Choose dates…" },
  ];
  const cur = enc(value);
  const inp = (k: "from" | "to") => value.kind === "range" ? (
    <input type="date" aria-label={k === "from" ? "From date" : "To date"} className={inputCls} value={value[k] ?? ""} onChange={(e) => onChange({ ...value, [k]: e.target.value || null })} />
  ) : null;
  return (
    <span className={cn("inline-flex min-w-0 flex-wrap items-center gap-2", className)}>
      <Select label={label} value={opts.some((o) => o.value === cur) ? cur : "all"} onChange={(v) => onChange(dec(v, value))} options={opts} className="min-w-0 max-w-[250px]" />
      {value.kind === "range" ? <>{inp("from")}<span className="text-ink-3">to</span>{inp("to")}</> : null}
    </span>
  );
}

export function FilterBar() {
  const { filters: f, setFilters, summary, ctx, where, teamLabel, periodText, user } = useData();
  const [open, setOpen] = useState(false);
  const act = useQuery(`SELECT count(*) AS n, count(DISTINCT game_id) AS g, count(DISTINCT batter_name) AS h, count(*) FILTER (WHERE is_pa_terminal_pitch AND pa_is_complete) AS pa FROM enriched_pitches WHERE ${where}`);
  const a = act.data?.[0];
  const active = SEVEN(f).filter(Boolean).length;
  const cats = [...new Set(Object.values(user.gameTags))].sort();
  const teams = [{ value: OUR_TEAM_CODE, label: "Alabama hitters" }, { value: "ALL", label: "Every hitter" }, ...(summary?.teams ?? []).filter((t) => t.batter_team && t.batter_team !== OUR_TEAM_CODE).map((t) => ({ value: t.batter_team!, label: t.batter_team!, group: "Other teams" }))];
  const num = (k: "minPA" | "minN", label: string, note: string) => (
    <label className="block space-y-1"><span className="font-medium">{label}</span>
      <input type="number" min={0} max={1000} className={cn(inputCls, "num w-full")} value={f[k]} onChange={(e) => setFilters({ [k]: Math.max(0, Math.min(1000, Math.round(Number(e.target.value) || 0))) })} />
      <span className="block text-[13px] text-ink-3">{note}</span></label>
  );
  return (
    <div className="no-print border-b border-line bg-surface">
      <div className="mx-auto max-w-[1680px] px-4 py-2 sm:px-6">
        <div className="flex items-center gap-2 lg:hidden">
          <Button size="sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}><SlidersHorizontal aria-hidden /> Filters{active ? ` (${active})` : ""}</Button>
          <span className="truncate text-sm text-ink-2">{teamLabel} · {periodText}</span>
        </div>
        <div className={cn("flex-wrap items-center gap-2 lg:flex", open ? "flex pt-2" : "hidden")}>
          <Select label="Team" value={f.team} onChange={(team) => setFilters({ team })} options={teams} className="w-[158px]" />
          <PeriodSelect value={f.period} onChange={(period) => setFilters({ period })} />
          <Select label="Pitcher hand" value={f.pitcherHand} onChange={(pitcherHand) => setFilters({ pitcherHand })} options={[{ value: "ALL", label: "vs RHP and LHP" }, { value: "R", label: "vs RHP" }, { value: "L", label: "vs LHP" }]} className="w-[152px]" />
          <Select label="Pitch type" value={f.pitch} onChange={(pitch) => setFilters({ pitch })} className="w-[150px]" options={[{ value: "ALL", label: "All pitches" }, { value: "G:Fastball", label: "Fastballs", group: "Families" }, { value: "G:Breaking", label: "Breaking balls", group: "Families" }, { value: "G:Offspeed", label: "Offspeed", group: "Families" }, ...PITCH_TYPES.map((t) => ({ value: `T:${t}`, label: PITCH_TYPE_NAME[t], group: "Types" }))]} />
          <Pop trigger={<Button size="md"><SlidersHorizontal aria-hidden /> More{f.categories.length ? ` (${f.categories.length})` : ""}</Button>}>
            <div className="space-y-4">
              {num("minPA", "Minimum plate appearances", "For rankings, percentiles and the approach map.")}
              {num("minN", "Minimum chances", "Splits under this are dimmed or left out.")}
              <div className="space-y-1.5"><span className="font-medium">Game categories</span>
                {cats.length ? [...cats, ""].map((c) => <div key={c}><Check checked={f.categories.includes(c)} onChange={(on) => setFilters({ categories: on ? [...f.categories, c] : f.categories.filter((x) => x !== c) })}>{c || "Uncategorized"}</Check></div>) : <p className="text-[13px] text-ink-3">Label games (scrimmage, conference…) on the Data page to filter by them.</p>}
              </div>
            </div>
          </Pop>
          {active ? <Button variant="ghost" onClick={() => setFilters(DEFAULT_FILTERS)}><X aria-hidden /> Reset filters</Button> : null}
          <p className="num ml-auto text-sm text-ink-2" aria-live="polite">
            {a ? <><strong className="font-medium text-ink">{Number(a.n).toLocaleString()}</strong> of {summary?.pitches.toLocaleString()} pitches · {Number(a.pa).toLocaleString()} PA · {Number(a.h)} hitters · {Number(a.g)} of {ctx.gameIds.length} games</> : <span>&nbsp;</span>}
          </p>
        </div>
        {f.pitch !== "ALL" ? <p className="pt-1 text-[13px] text-ink-3">With a pitch filter on, plate-appearance results (AVG, OPS, K%, BB%) count only plate appearances that ended on that pitch.</p> : null}
      </div>
    </div>
  );
}
