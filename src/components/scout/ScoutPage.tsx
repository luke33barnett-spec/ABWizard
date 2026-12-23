"use client";

import { useMemo, useState } from "react";
import { useData } from "@/components/providers/DataProvider";
import { useScan } from "@/components/providers/ScanProvider";
import { FindingList, ScanStatus } from "@/components/scout/Finding";
import { useMethodology } from "@/components/shell/Methodology";
import { Button, Check, PageHead, Section, Segmented, Select } from "@/components/ui";
import { displayName } from "@/lib/baseball";

type Tone = "all" | "strength" | "concern" | "habit";
export function ScoutPage() {
  const { hitters, filters } = useData();
  const { result, progress } = useScan(true);
  const methodology = useMethodology();
  const [who, setWho] = useState("ALL");
  const [tone, setTone] = useState<Tone>("all");
  const [explore, setExplore] = useState(false);
  const source = result?.findings ?? progress?.findings;
  const all = useMemo(() => source ?? [], [source]);
  const list = useMemo(() => all.filter((f) => (who === "ALL" || f.hitter === who) && (tone === "all" || f.tone === tone) && (explore || f.evidence !== "Exploratory")), [all, who, tone, explore]);
  const names = hitters.filter((h) => filters.team === "ALL" || h.team === filters.team);
  const weak = all.filter((f) => f.evidence === "Exploratory" && (who === "ALL" || f.hitter === who)).length;
  return (
    <div className="space-y-5">
      <PageHead title="Auto-Scout" sub="Looks through every count, pitch, location and sequence for what separates each hitter from his teammates or from his own norm." actions={<Button variant="ghost" onClick={methodology}>How findings are judged</Button>} />
      <Section>
        <ScanStatus />
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-4">
          <Select label="Hitter" value={who} onChange={setWho} options={[{ value: "ALL", label: "Whole team" }, ...names.map((h) => ({ value: h.name, label: displayName(h.name) }))]} />
          <Segmented label="Kind" value={tone} onChange={setTone} options={[{ value: "all", label: "All" }, { value: "concern", label: "Concerns" }, { value: "strength", label: "Strengths" }, { value: "habit", label: "Habits" }]} />
          <Check checked={explore} onChange={setExplore}>Include {weak} exploratory</Check>
          <span className="num ml-auto text-sm text-ink-2">{list.length} findings</span>
        </div>
      </Section>
      {source ? <FindingList findings={list} showHitter={who === "ALL"} /> : null}
    </div>
  );
}
