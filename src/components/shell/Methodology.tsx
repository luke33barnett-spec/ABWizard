"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { Drawer, inputCls } from "@/components/ui";
import { Definition } from "@/components/ui/metric";
import { DNA_BARS, MIN_GROUP, TRAIT_RULES } from "@/lib/dna";
import { METRIC_IDS, METRICS, type MetricGroup } from "@/lib/stats/registry";
import { cn } from "@/lib/utils";

const Ctx = createContext<() => void>(() => undefined);
export const useMethodology = () => useContext(Ctx);

const GROUPS: MetricGroup[] = ["Swing decisions", "Contact", "Two-strike", "Batted ball", "Outcomes", "Volume"];
const NOTES: [string, ReactNode][] = [
  ["What is included", "Every pitch in the files you imported, fall and spring together unless you filter. Exact duplicates are removed. Tracking files can include scrimmages, so totals here are not official statistics."],
  ["Team and teammate rates", "Added up from every pitch: total swings divided by total pitches, for example. Player percentages are never averaged. “Teammates” always leaves the hitter himself out."],
  ["First-pitch swing rate and the 0-0 cell", "Both count pitches thrown at 0-0. A plate appearance whose first pitch was not tracked has no 0-0 pitch and is left out, so the denominator can be lower than plate appearances."],
  ["Strike zone", "17 inches plus a ball’s width: 0.83 ft each side of center, 1.5 to 3.5 ft high for every hitter. Heart is the middle two-thirds of that box. Shadow reaches one third past the edge, Chase to twice the box, Waste is beyond."],
  ["Counts", "A count is the balls and strikes before the pitch. “Pitches in a count” and “what happened after reaching a count” are different questions and are labeled separately. Reaching a count is counted once per plate appearance, however many two-strike fouls follow."],
  ["Sequences", "Consecutive pitches of one plate appearance against one pitcher. Nothing crosses a missing pitch. These are pitch-pair separations, not measured tunnels: pitch trajectories are not in the files."],
  ["Small samples", "Values resting on fewer chances than the metric’s suggested minimum are italic. The minimums are this app’s own display rules, not published standards."],
  ["Percentiles", `Among hitters in the imported data who meet the minimum plate appearances and the metric’s own minimum. Ties share a percentile. Hidden when fewer than ${MIN_GROUP} hitters qualify. They are not conference or national percentiles.`],
  ["Ranges", "A 95% range (Wilson interval) shows how far a rate could be from the hitter’s underlying rate through chance alone."],
  ["Auto-Scout evidence", "Every check in a scan is compared with teammates in the same spot or with his other pitches. Strong: still stands out after correcting for the number of checks, with 25 or more chances. Moderate: weaker, 15 or more chances. Exploratory: worth a look at video, not a conclusion."],
  ["Decision differential", "Heart swing rate minus chase rate. It describes how well a hitter separates pitches to hit from pitches to leave. It is not a run-value model."],
];

export function MethodologyProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const show = useMemo(() => () => setOpen(true), []);
  const s = q.trim().toLowerCase();
  const hit = (t: string) => !s || t.toLowerCase().includes(s);
  return (
    <Ctx.Provider value={show}>
      {children}
      <Drawer open={open} onClose={() => setOpen(false)} title="How the numbers work" sub="Every definition used on every page">
        <div className="space-y-6 p-5">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a statistic or term" aria-label="Find a statistic or term" className={cn(inputCls, "w-full")} />
          {NOTES.some(([h, b]) => hit(h + String(b))) ? (
            <dl className="space-y-3">{NOTES.filter(([h, b]) => hit(h + String(b))).map(([h, b]) => <div key={h}><dt className="font-medium">{h}</dt><dd className="text-sm text-ink-2">{b}</dd></div>)}</dl>
          ) : null}
          {GROUPS.map((g) => {
            const ids = METRIC_IDS.filter((m) => METRICS[m].group === g && hit(METRICS[m].name + METRICS[m].abbr + METRICS[m].definition));
            return ids.length ? (
              <section key={g}><h3 className="border-b border-line pb-1 text-base font-semibold">{g}</h3>
                <div className="divide-y divide-line text-sm">{ids.map((m) => <div key={m} className="py-3"><Definition id={m} /></div>)}</div>
              </section>
            ) : null;
          })}
          {hit("descriptor traits hitter dna") ? (
            <section className="text-sm"><h3 className="border-b border-line pb-1 text-base font-semibold">Hitter descriptors</h3>
              <p className="py-2 text-ink-2">Applied only when enough hitters and enough chances exist. DNA bars: {DNA_BARS.map((b) => b.label.toLowerCase()).join(", ")}.</p>
              <ul className="space-y-1.5">{TRAIT_RULES.map((t) => <li key={t.label}><strong className="font-medium">{t.label}:</strong> <span className="text-ink-2">{t.rule}.</span></li>)}</ul>
            </section>
          ) : null}
        </div>
      </Drawer>
    </Ctx.Provider>
  );
}
