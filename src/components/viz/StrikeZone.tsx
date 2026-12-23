"use client";

import { useMemo, useState } from "react";
import { CALL_LABEL, displayName, fmtDate, PITCH_TYPE_NAME, RESULT_LABEL } from "@/lib/baseball";
import { GROUP_COLOR } from "@/lib/color";
import { cn } from "@/lib/utils";

/** Columns a plotted pitch needs. */
export const POINT_COLS =
  "pitch_uid, pa_uid, batter_name, batter_side, pitcher_name, pitcher_throws, CAST(game_date AS VARCHAR) AS game_date, count_str, pitch_type, pitch_group, pitch_call, rel_speed, plate_loc_side, plate_loc_height, inside_offset, in_zone, attack_zone, exit_speed, launch_angle, is_pa_terminal_pitch, pa_result, pa_pitch_seq, prev_pitch_type, prev_plate_loc_side, prev_plate_loc_height, video_url";
export interface PitchPoint {
  pitch_uid: string; pa_uid: string; batter_name: string; batter_side: string | null; pitcher_name: string | null; pitcher_throws: string | null; game_date: string; count_str: string | null;
  pitch_type: string | null; pitch_group: string | null; pitch_call: string; rel_speed: number | null; plate_loc_side: number | null; plate_loc_height: number | null; inside_offset: number | null;
  in_zone: boolean | null; attack_zone: string | null; exit_speed: number | null; launch_angle: number | null; is_pa_terminal_pitch: boolean; pa_result: string | null; pa_pitch_seq: number;
  prev_pitch_type: string | null; prev_plate_loc_side: number | null; prev_plate_loc_height: number | null; video_url: string | null;
}
export type View = "catcher" | "pitcher";

// One shared field: feet → drawing units. Equal scale on both axes.
export const W = 320;
export const H = 360;
const S = 66;
export const ZX = 0.83;
export const ZB = 1.5;
export const ZT = 3.5;
export const sx = (ft: number, view: View = "catcher") => W / 2 + (view === "pitcher" ? -ft : ft) * S;
export const sy = (ft: number) => 24 + (4.75 - ft) * S;
const cx = (v: number) => Math.max(-2.3, Math.min(2.3, v));
const cy = (v: number) => Math.max(-0.1, Math.min(4.95, v));
const band = (u: number) => ({ x: ZX * u, t: 2.5 + u, b: 2.5 - u });

export function ZoneFrame({ view = "catcher", grid = true, zones, side }: { view?: View; grid?: boolean; zones?: boolean; side?: string | null }) {
  const third = (ZX * 2) / 3;
  const inLeft = (side === "R") === (view === "catcher"); // RHH stand on the 3B side: left in the catcher's view
  return (
    <g className="pointer-events-none">
      {zones ? [2, 1.33, 0.67].map((u) => {
        const b = band(u);
        return <rect key={u} x={W / 2 - b.x * S} y={sy(b.t)} width={b.x * 2 * S} height={(b.t - b.b) * S} fill="none" stroke="var(--line-strong)" strokeWidth={1} strokeDasharray="2 4" />;
      }) : null}
      {grid ? [1, 2].map((i) => (
        <g key={i} stroke="var(--line-strong)" strokeWidth={1}>
          <line x1={sx(-ZX + third * i)} x2={sx(-ZX + third * i)} y1={sy(ZT)} y2={sy(ZB)} />
          <line x1={sx(-ZX)} x2={sx(ZX)} y1={sy(ZB + (2 / 3) * i)} y2={sy(ZB + (2 / 3) * i)} />
        </g>
      )) : null}
      <rect x={sx(-ZX)} y={sy(ZT)} width={ZX * 2 * S} height={(ZT - ZB) * S} fill="none" stroke="var(--ink-2)" strokeWidth={1.75} />
      <path d={view === "catcher" ? `M${sx(-0.708)} 338 H${sx(0.708)} V346 L${W / 2} 356 L${sx(-0.708)} 346 Z` : `M${sx(-0.708)} 356 H${sx(0.708)} V348 L${W / 2} 338 L${sx(-0.708)} 348 Z`} fill="var(--surface-3)" stroke="var(--ink-3)" />
      {side === "R" || side === "L" ? (
        <g fill="var(--ink-3)" fontSize={12}>
          <text x={4} y={H - 8}>{inLeft ? "← Inside" : "← Away"}</text>
          <text x={W - 4} y={H - 8} textAnchor="end">{inLeft ? "Away →" : "Inside →"}</text>
        </g>
      ) : (
        <g fill="var(--ink-3)" fontSize={12}>
          <text x={4} y={H - 8}>{view === "catcher" ? "← 3B side" : "← 1B side"}</text>
          <text x={W - 4} y={H - 8} textAnchor="end">{view === "catcher" ? "1B side →" : "3B side →"}</text>
        </g>
      )}
    </g>
  );
}

type Mark = "ball" | "called" | "whiff" | "foul" | "inplay";
const markOf = (c: string): Mark => (c === "StrikeSwinging" ? "whiff" : c === "FoulBall" ? "foul" : c === "InPlay" ? "inplay" : c === "StrikeCalled" ? "called" : "ball");
const MARK_LABEL: Record<Mark, string> = { ball: "Ball", called: "Called strike", whiff: "Swing & miss", foul: "Foul", inplay: "In play" };

function Glyph({ m, x, y, r, color, dim }: { m: Mark; x: number; y: number; r: number; color: string; dim?: boolean }) {
  const o = dim ? 0.18 : 1;
  switch (m) {
    case "ball":
      return <circle cx={x} cy={y} r={r - 1} fill="none" stroke={color} strokeWidth={2} opacity={o} />;
    case "called":
      return <rect x={x - r + 1} y={y - r + 1} width={r * 2 - 2} height={r * 2 - 2} rx={1.5} fill="none" stroke={color} strokeWidth={2.2} opacity={o} />;
    case "whiff":
      return <path d={`M${x - r + 1.5} ${y - r + 1.5} L${x + r - 1.5} ${y + r - 1.5} M${x - r + 1.5} ${y + r - 1.5} L${x + r - 1.5} ${y - r + 1.5}`} stroke={color} strokeWidth={2.4} strokeLinecap="round" fill="none" opacity={o} />;
    case "foul":
      return <path d={`M${x} ${y - r} L${x + r} ${y + r * 0.8} L${x - r} ${y + r * 0.8} Z`} fill={color} stroke="var(--surface)" strokeWidth={1.5} opacity={o} />;
    case "inplay":
      return <circle cx={x} cy={y} r={r} fill={color} stroke="var(--surface)" strokeWidth={2} opacity={o} />;
  }
}

export function StrikeZonePlot({ pitches, view = "catcher", vectors, numbered, highlight, onPitch, side, title = "Pitch locations" }: {
  pitches: PitchPoint[]; view?: View; vectors?: boolean; numbered?: boolean; highlight?: (p: PitchPoint) => boolean; onPitch?: (p: PitchPoint) => void; side?: string | null; title?: string;
}) {
  const [hover, setHover] = useState<PitchPoint | null>(null);
  const r = numbered ? 11 : pitches.length > 400 ? 4.5 : 6;
  const pts = useMemo(
    () => pitches
      .filter((p) => p.plate_loc_side !== null && p.plate_loc_height !== null)
      .map((p) => ({ p, x: sx(cx(p.plate_loc_side!), view), y: sy(cy(p.plate_loc_height!)), color: GROUP_COLOR[p.pitch_group ?? "Other"] ?? GROUP_COLOR.Other, dim: highlight ? !highlight(p) : false }))
      .sort((a, b) => (numbered ? 0 : Number(b.dim) - Number(a.dim))),
    [pitches, view, highlight, numbered],
  );
  return (
    <div className="relative mx-auto w-full max-w-[420px]">
      <svg data-chart viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full select-none" role="img" aria-label={`${title}, ${view}'s view: ${pts.length} pitches`}>
        <ZoneFrame view={view} zones side={side} />
        {vectors ? pts.map(({ p, x, y, dim }) => p.prev_plate_loc_side !== null && p.prev_plate_loc_height !== null && !dim ? (
          <g key={`v${p.pitch_uid}`} opacity={0.65}>
            <line x1={sx(cx(p.prev_plate_loc_side), view)} y1={sy(cy(p.prev_plate_loc_height))} x2={x} y2={y} stroke="var(--ink-3)" strokeWidth={1.25} strokeDasharray="4 3" />
            <circle cx={sx(cx(p.prev_plate_loc_side), view)} cy={sy(cy(p.prev_plate_loc_height))} r={2.5} fill="var(--ink-3)" />
          </g>
        ) : null) : null}
        {numbered ? <polyline points={pts.map((q) => `${q.x},${q.y}`).join(" ")} fill="none" stroke="var(--ink-3)" strokeWidth={1.25} /> : null}
        {pts.map(({ p, x, y, color, dim }) => (
          <g key={p.pitch_uid} onMouseEnter={() => setHover(p)} onMouseLeave={() => setHover(null)} onClick={() => onPitch?.(p)} className={onPitch ? "cursor-pointer" : undefined}>
            <circle cx={x} cy={y} r={r + 4} fill="transparent" />
            {numbered ? (
              <>
                <circle cx={x} cy={y} r={r} fill={color} stroke="var(--surface)" strokeWidth={2} />
                <text x={x} y={y + 4.5} textAnchor="middle" fontSize={13} fontWeight={700} fill="#fff">{p.pa_pitch_seq}</text>
              </>
            ) : <Glyph m={markOf(p.pitch_call)} x={x} y={y} r={r} color={color} dim={dim} />}
          </g>
        ))}
      </svg>
      {hover ? (
        <div className="pointer-events-none absolute left-2 right-2 top-1 z-10 rounded-md border border-line-strong bg-surface-2 px-3 py-2 text-[13px] shadow-lg">
          <div className="flex justify-between gap-2 font-medium"><span>{PITCH_TYPE_NAME[hover.pitch_type ?? ""] ?? "Unclassified pitch"}{hover.rel_speed ? ` ${hover.rel_speed.toFixed(1)} mph` : ""}</span><span className="num">{hover.count_str ?? "count unknown"}</span></div>
          <div className="text-ink-2">
            {CALL_LABEL[hover.pitch_call]}{hover.is_pa_terminal_pitch && hover.pa_result ? ` → ${RESULT_LABEL[hover.pa_result] ?? hover.pa_result}` : ""}{hover.exit_speed ? ` · ${hover.exit_speed.toFixed(1)} mph off the bat` : ""}
          </div>
          <div className="truncate text-ink-3">{displayName(hover.batter_name)} vs {displayName(hover.pitcher_name)} ({hover.pitcher_throws ?? "?"}HP) · {fmtDate(hover.game_date)}</div>
        </div>
      ) : null}
    </div>
  );
}

export function PitchLegend({ className }: { className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-2", className)}>
      {(["Fastball", "Breaking", "Offspeed"] as const).map((g) => <span key={g} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: GROUP_COLOR[g] }} />{g}</span>)}
      {(Object.keys(MARK_LABEL) as Mark[]).map((m) => <span key={m} className="inline-flex items-center gap-1"><svg width={14} height={14} aria-hidden><Glyph m={m} x={7} y={7} r={5.5} color="var(--ink-2)" /></svg>{MARK_LABEL[m]}</span>)}
    </div>
  );
}
