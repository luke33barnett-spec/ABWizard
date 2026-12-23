# ABWizard v2 overhaul — implementation checklist

Full requirements: `docs/V2_SPEC.md`. Branch: `abwizard-v2-overhaul`. Never merge to `main` or deploy without the owner's approval.
Legend: `[ ]` not started · `[~]` partial (see note) · `[x]` done **and exercised by a test or browser run**.

## Design decisions
- **One definition of everything.** `src/lib/stats/registry.ts` owns every metric; `src/lib/stats/filters.ts` owns every filter→SQL condition. Dashboards, scanner, Ask, reports and exports all go through both.
- **No AI.** All external providers, SDKs, the `/api/analyze` route and AI env vars are removed. Ask ABWizard is a typed, deterministic parser.
- **SQL Playground removed** (spec Phase 15: "Never execute arbitrary user-entered SQL"). Replaced by the visual query builder and a read-only "View calculation" drawer.
- **Data safety.** v1 snapshot key `dataset-snapshot-v2` is only ever read, never rewritten by v2; v2 writes `dataset-snapshot-v3`. Rolling back to v1 keeps working. IndexedDB version stays at 1 (no schema upgrade that could block or fail).
- **Previews.** `vercel.json` turns off automatic Vercel deployments for this branch only. Delete that entry to get a (protected) preview.
- **No player data in git**, including names in docs and tests. Fixtures use fictional players.

## P0
- [ ] 1 Remove Gemini/Claude
- [ ] 15 Local Ask ABWizard
- [ ] 1 Statistical audit, metric registry, methodology panel
- [ ] 2 Identity review, data-quality dashboard, backup/restore
- [ ] 14 Auto-Scout performance (batched, progress, cancel, cache)
- [ ] Snapshot migration v1 → v2
- [ ] Periods, dataset clarity (total vs active)
## P1
- [ ] 3 Visual system (dark/light/system)
- [ ] 4 Navigation, filter bar, player search, favorites
- [ ] 5 Team dashboard + approach map
- [ ] 7 Hitter DNA
- [ ] 6 Hitter profile sections
- [ ] 16 Reports
- [ ] 17 Presentation mode
## P2
- [ ] 8 Swing decisions
- [ ] 9 Count matrix enhancements
- [ ] 10 Zone maps
- [ ] 11 Sequence explorer
- [ ] 12 Trends
- [ ] 13 Compare + similar approach
## Wrap-up
- [ ] 18 Benchmarks at 30k/100k/500k
- [ ] 19 Test suite, cross-surface consistency, layout checks
- [ ] Docs, before/after screenshots, walkthrough
