/**
 * Synthetic CSVs of any size for benchmarks: distinct seeded demo seasons with
 * their dates and IDs shifted. Four name sets give a 40-hitter Alabama roster.
 * Fictional players only.
 *   tsx scripts/scale-data.ts <pitches> <outDir>
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { generateDemoFiles } from "../src/lib/mock-data";

const PREFIX = ["", "Mc", "Van", "De"];

export function scaledFiles(target: number): { name: string; text: string }[] {
  const out: { name: string; text: string }[] = [];
  let n = 0;
  for (let k = 0; n < target; k++) {
    for (const f of generateDemoFiles(1000 + k)) {
      if (n >= target) break;
      const lines = f.text.split("\n");
      const head = lines[0].split(",").map((h) => h.replace(/"/g, ""));
      const uid = head.findIndex((h) => /^pitchuid$/i.test(h));
      const gid = head.findIndex((h) => /^game ?id$/i.test(h));
      const date = head.findIndex((h) => /^(game ?)?date$/i.test(h));
      const who = head.findIndex((h) => /^batter(name)?$/i.test(h));
      const bid = head.findIndex((h) => /^batter ?id$/i.test(h));
      const body = lines.slice(1).filter(Boolean).slice(0, target - n).map((l) => {
        const c = l.match(/("([^"]|"")*"|[^,]*)(,|$)/g)!.map((x) => x.replace(/,$/, ""));
        if (uid >= 0) c[uid] = `${c[uid]}-${k}`;
        if (gid >= 0) c[gid] = `${c[gid]}-${k}`;
        if (who >= 0 && k % 4) c[who] = c[who].replace(/^("?)/, `$1${PREFIX[k % 4]}`);
        if (bid >= 0 && c[bid]) c[bid] = c[bid].replace(/"?$/, (q) => `${k % 4}${q}`);
        if (date >= 0 && k % 2) c[date] = c[date].replace(/2026/, "2025").replace(/-0[2-6]-/, "-10-").replace(/^0?[2-6]\//, "10/");
        return c.slice(0, head.length).join(",");
      });
      n += body.length;
      out.push({ name: `scale_${k}_${f.name}`, text: [lines[0], ...body].join("\n") });
    }
  }
  return out;
}

if (process.argv[1]?.endsWith("scale-data.ts")) {
  const [, , n, dir] = process.argv;
  mkdirSync(dir, { recursive: true });
  for (const f of scaledFiles(Number(n))) writeFileSync(join(dir, f.name), f.text);
}
