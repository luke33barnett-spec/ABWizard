# ABWizard

Pitch-level analysis for University of Alabama hitters: what each hitter does in each count, on each pitch, after each sequence, and when he freezes.

Everything runs in the browser. TrackMan and TruMedia CSV files are read, stored and analyzed on your computer. There is no AI service, account, key or fee, and it works with the network off once loaded.

| Page | What it is for |
|---|---|
| **Team** | Team line, what stands out, the approach map, and a sortable roster you can export |
| **Hitters** | A profile for each hitter: DNA, discipline, counts, freeze report, sequencing, situations, zone, trends, findings, PA log |
| **Compare** | Two to four hitters, or one hitter in two periods |
| **Auto-Scout** | 46 checks across the roster, ranked, with evidence labels and the pitches behind each one |
| **Ask ABWizard** | Questions in plain English, answered by local rules |
| **Reports** | One-page or three-page reports for print, PDF or PNG |
| **Data** | Import, backup, data quality, player merges, dates and game tags |
| **Presentation mode** | Nine guided steps for a projector |

## Run it

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:3000 and import files, or load the fictional demo data. Needs Node.js 22 or newer and no environment variables.

## Check it

```bash
npm run check
```

That runs lint, types, tests and the production build.

## Documentation

- [How ABWizard calculates](docs/METHODOLOGY.md)
- [Ask ABWizard](docs/ASK.md): how it reads questions, with examples
- [Data, backup and deployment](docs/DATA_AND_DEPLOYMENT.md): read this before upgrading or changing computers
- [Five-minute walkthrough](docs/PRESENTATION.md)
- [Benchmarks](docs/BENCHMARKS.md)
- [Before and after screenshots](docs/screenshots)
- [CLAUDE.md](CLAUDE.md): architecture and decisions

Never commit player data. Git ignores `.csv` and `.abw` files.
