# Ask ABWizard

There is no AI service. A question is read by rules in this repository, answered by SQL on the pitches in your browser, and works with the network off. The same question on the same data always gives the same answer.

## How it works

1. **Read** (`src/lib/ask/parse.ts`). The question is matched against baseball vocabulary: statistics, pitches, counts, locations, dates, minimums, and the hitters in your data, including approved aliases and small typos.
2. **Structure** (`types.ts`). The result is a typed query, such as "leaderboard, chase rate, breaking balls, below the zone, lowest first". Anything outside the allowed lists is rejected.
3. **Calculate** (`engine.ts`). The query runs through the same statistic and filter definitions as every other page. Typed text never becomes SQL.
4. **Explain.** The answer leads with the number and its fraction, then the comparison, sample warning, table, chart, matching pitches, and "View calculation", which shows the SQL.

If a question is unclear, it asks. A shared last name asks which hitter. A name that is not in the data is never answered as someone else. Words it does not understand are named, not ignored. "Build a question" does the same thing with menus.

## Questions it answers

- Who has the lowest chase rate with at least 100 PA?
- What pitch makes [hitter] freeze the most with two strikes?
- What is [hitter]'s whiff rate against sliders?
- How often does [hitter] take fastballs in the heart of the zone?
- Compare [hitter] and [hitter] against left-handed pitching
- How does [hitter] compare to the team in plate discipline?
- Which hitters chase breaking balls below the zone most often?
- What happens to [hitter]'s approach with two strikes?
- What sequences produce the most whiffs for [hitter]?
- Who has improved their chase rate over the last 50 PA?
- Compare fall 2025 to spring 2026
- Show me every strikeout looking on a fastball
- Which hitters have high hard-hit rates but low contact rates?
- What is the difference between freeze rate and chase rate?
- Scouting report for [hitter]

Follow-ups keep the subject: "What about against sliders?", "Only lefties", "Compare him to [hitter]", "Now with two strikes". "He" means the hitter shown under the question box.

## What it will not answer

Predictions, lineup choices, league comparisons, pitching staff results, and statistics the files do not contain (bat speed, wOBA, barrels). It says so and offers the closest question it can answer.
