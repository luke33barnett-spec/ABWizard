# ABWizard v2 overhaul — implementation checklist

Full requirements: `docs/V2_SPEC.md`. Branch: `abwizard-v2-overhaul`. Never merge to `main` or deploy without the owner's approval.
Legend: `[ ]` not started · `[~]` partial (see note) · `[x]` done **and exercised by a test or browser run**.

## Design decisions
- **One definition of everything.** `src/lib/stats/registry.ts` owns every metric; `src/lib/stats/filters.ts` owns every filter→SQL condition. Dashboards, scanner, Ask, reports and exports all go through both.
- **No AI.** All external providers, SDKs, the `/api/analyze` route and AI env vars are removed. Ask ABWizard is a typed, deterministic parser.
- **SQL Playground removed** (spec Phase 15: "Never execute arbitrary user-entered SQL"). Replaced by the visual query builder and a read-only "View calculation" drawer.
- **Data safety.** v1 snapshot key `dataset-snapshot-v2` is only ever read, never rewritten by v2; v2 writes `dataset-snapshot-v3`. Rolling back to v1 keeps working. IndexedDB version stays at 1 (no schema upgrade that could block or fail).
- **Previews.** Pushing this branch builds a Vercel preview (turned on at the owner's request). Production still deploys only from `main`.
- **No player data in git**, including names in docs and tests. Fixtures use fictional players.

## P0
- [x] 1 Remove Gemini/Claude
- [x] 15 Local Ask ABWizard
- [x] 1 Statistical audit, metric registry, methodology panel
- [x] 2 Identity review, data-quality dashboard, backup/restore
- [x] 14 Auto-Scout performance (batched, progress, cancel, cache)
- [x] Snapshot migration v1 → v2
- [x] Periods, dataset clarity (total vs active)
## P1
- [x] 3 Visual system (dark/light/system)
- [x] 4 Navigation, filter bar, player search, favorites
- [x] 5 Team dashboard + approach map
- [x] 7 Hitter DNA
- [x] 6 Hitter profile sections
- [x] 16 Reports
- [x] 17 Presentation mode
## P2
- [x] 8 Swing decisions
- [x] 9 Count matrix enhancements
- [x] 10 Zone maps
- [x] 11 Sequence explorer
- [x] 12 Trends
- [x] 13 Compare + similar approach
## Wrap-up
- [x] 18 Benchmarks at 30k/100k/500k (`docs/BENCHMARKS.md` lists the targets not met)
- [x] 19 Test suite, cross-surface consistency, layout checks
- [x] Docs, before/after screenshots, walkthrough

## Known limitations
- Compare: hitters share the filter bar. Only the two-period view has its own dates.
- Benchmarks: targets not met are listed in `docs/BENCHMARKS.md`.
- Tested with synthetic files in Chromium. Not tested with the real 2025-26 exports, or in Safari or Firefox.
- The strike zone is one fixed size for every hitter.
- Ask understands the vocabulary in `src/lib/ask/parse.ts`. Other wording gets a clarifying question.
- Merges are per browser. Share them with a backup file.
