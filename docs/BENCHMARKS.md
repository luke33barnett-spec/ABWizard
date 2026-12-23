# Benchmarks

Measured in the production build with headless Chromium 1440 × 900 on a 4-core Linux container with 15 GB of memory. Synthetic data, 40 hitters on the roster at 30,000 pitches and 70 at the larger sizes. Times are from the click to the finished screen, in milliseconds unless marked. One run each at 100,000 and 500,000, two at 30,000. A laptop will differ.

| | Target | 30,000 | 100,000 | 500,000 |
|---|---|---|---|---|
| Import CSV files, including saving | | 3.7–4.7 s | 12.4 s | 60.3 s |
| Longest freeze during import | | 150 | 572 | **2,263** |
| Open the app with saved data | | 4.0 s | 7.2 s | **28.2 s** |
| Return to the Team page (cached) | 250 | 170 | 163 | 213 |
| Undo a filter (cached) | 250 | 58 | 135 | 123 |
| Apply a new filter | | 298 | 502 | **1,005** |
| Open a profile, first one | 500 | **868–905** | 232 | 356 |
| Open a profile, next ones | 500 | 84–137 | 127–233 | 168–323 |
| Slowest of 8 Ask questions | 1,000 | 77 | 138 | 282 |
| Auto-Scout, whole team | | 1.1 s | 2.1 s | 5.0 s |
| Longest freeze during a scan | | 80 | 164 | 225 |

**Not met:** the first profile opened after a load took about 0.9 s at 30,000 pitches. At 500,000 the app is usable once open, but opening takes 28 s, the page freezes for about 2 s while importing, and a new filter takes 1 s. About 2.5 s of every start is loading the database engine, even with no data.

To repeat: `npx tsx scripts/scale-data.ts 100000 <folder>` writes the synthetic files.
