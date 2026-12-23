# How ABWizard calculates

Every number in the app comes from one place: `src/lib/stats/registry.ts` defines the statistics and `src/lib/stats/filters.ts` defines the filters. Team, Profile, Compare, Auto-Scout, Ask ABWizard and Reports all use both, and `tests/surfaces.test.ts` checks that they agree. The same definitions are in the app under the book icon.

**These are tracking-data statistics, not official ones.** The files include fall 2025 and spring 2026. Nothing in the app assumes a pitch came from an official game. Use the Dates filter or tag games on the Data page to narrow what is counted.

## Statistics

Every rate is shown with its numerator and denominator. A team rate adds the numerators and the denominators; it is never an average of percentages. "Minimum" is the denominator below which a value is shown in italics and left out of percentiles.

| Statistic | Numerator | Denominator | Minimum | Better for the hitter |
|---|---|---|---|---|
| Pitches (P) | Pitches | — | — | Descriptive |
| Plate Appearances (PA) | Completed PA | — | — | Descriptive |
| Balls in Play (BIP) | Balls in play | — | — | Descriptive |
| Swing Rate (Swing%) | Swings (misses, fouls, balls in play) | Pitches | 50 | Descriptive |
| Take Rate (Take%) | Takes | Pitches | 50 | Descriptive |
| Zone Swing Rate (Z-Swing%) | Swings at in-zone pitches | In-zone pitches | 40 | Descriptive |
| Freeze Rate (Freeze%) | Takes on in-zone pitches | In-zone pitches | 40 | Descriptive |
| Heart-Zone Swing Rate (Heart Swing%) | Swings at Heart pitches | Heart pitches | 25 | Higher |
| Heart-Zone Take Rate (Heart Take%) | Takes on Heart pitches | Heart pitches | 25 | Lower |
| Chase Rate (Chase%) | Swings at out-of-zone pitches | Out-of-zone pitches | 40 | Lower |
| First-Pitch Swing Rate (1st-Pitch Swing%) | Swings at 0-0 | Pitches thrown at 0-0 | 30 | Descriptive |
| First-Pitch Strike Swing Rate (1st-Pitch Z-Swing%) | Swings at in-zone 0-0 pitches | In-zone 0-0 pitches | 20 | Descriptive |
| Zone Rate Seen (Zone%) | In-zone pitches | Pitches with a tracked location | 50 | Descriptive |
| Called Strikes per Take (CStr%) | Called strikes | Takes | 40 | Lower |
| Called Strikes + Whiffs (CSW%) | Called strikes + whiffs | Pitches | 50 | Lower |
| Whiff Rate (Whiff%) | Swings and misses | Swings | 30 | Lower |
| Contact Rate (Contact%) | Fouls + balls in play | Swings | 30 | Higher |
| Zone Contact Rate (Z-Contact%) | Contact on in-zone swings | Swings at in-zone pitches | 30 | Higher |
| Chase Contact Rate (O-Contact%) | Contact on out-of-zone swings | Swings at out-of-zone pitches | 25 | Descriptive |
| Foul Rate (Foul%) | Foul balls | Swings | 30 | Descriptive |
| In-Play Rate (InPlay%) | Balls in play | Swings | 30 | Descriptive |
| Two-Strike Contact Rate (2K Contact%) | Contact on two-strike swings | Swings with two strikes | 25 | Higher |
| Two-Strike Whiff Rate (2K Whiff%) | Misses on two-strike swings | Swings with two strikes | 25 | Lower |
| Two-Strike Chase Rate (2K Chase%) | Two-strike swings out of the zone | Two-strike pitches out of the zone | 25 | Lower |
| Two-Strike Freeze Rate (2K Freeze%) | Two-strike takes in the zone | Two-strike in-zone pitches | 20 | Lower |
| Hard-Hit Rate (HardHit%) | Balls in play at 95+ mph | Balls in play with a tracked exit velocity | 20 | Higher |
| Weak-Contact Rate (Weak%) | Under 80 mph, or over 50° launch | Balls in play with a tracked exit velocity | 20 | Lower |
| Sweet-Spot Rate (SwSp%) | Launch angle 8–32° | Balls in play with a tracked launch angle | 20 | Higher |
| Average Exit Velocity (Avg EV) | Sum of exit velocities | Balls in play with a tracked exit velocity | 20 | Higher |
| Maximum Exit Velocity (Max EV) | Highest exit velocity | Balls in play with a tracked exit velocity | 10 | Higher |
| Average Launch Angle (Avg LA) | Sum of launch angles | Balls in play with a tracked launch angle | 20 | Descriptive |
| Strikeout Rate (K%) | Strikeouts | Completed PA | 50 | Lower |
| Looking Strikeout Rate (K-Looking%) | Strikeouts on a called strike | Completed PA | 50 | Lower |
| Walk Rate (BB%) | Walks | Completed PA | 50 | Higher |
| Strikeout or Weak Contact (K/Weak%) | Strikeouts + weak contact | Completed PA | 50 | Lower |
| Batting Average (AVG) | Hits | At-bats | 50 | Higher |
| Batting Average on Contact (AVG Contact) | Hits | At-bats ending with a ball in play | 20 | Higher |
| On-Base Percentage (OBP) | H + BB + HBP | AB + BB + HBP + SF | 50 | Higher |
| Slugging Percentage (SLG) | Total bases | At-bats | 50 | Higher |
| On-Base Plus Slugging (OPS) | OBP + SLG | Each part keeps its own denominator | 50 | Higher |
| Isolated Power (ISO) | Total bases − hits | At-bats | 50 | Higher |
| Decision Differential (Dec Diff) | Heart Swing% − Chase% | Each part keeps its own denominator | 25 | Higher |

Swing rate, freeze rate and other descriptive statistics are never colored good or bad. Taking a strike early in the count can be the plan.

## What counts as what

- **Swing:** a miss, foul or ball in play. A foul tip is a miss.
- **Take:** a pitch he could have offered at and did not. Intentional balls, pitchouts, clock violations and unknown calls count as neither a swing nor a take.
- **Strike zone:** 0.83 ft either side of the middle of the plate, 1.5 to 3.5 ft high, for every hitter. It is a fixed approximation, not each hitter's own zone or the umpire's.
- **Attack zones:** distance from the center of the zone, where 1.0 is the edge. Heart is up to 0.67, Shadow to 1.33, Chase to 2.0, Waste beyond.
- **Inside and away** follow the side he batted from on that pitch. Switch hitters are handled pitch by pitch.
- **Count groups:** first pitch (0-0), ahead (1-0, 2-0, 3-0, 2-1, 3-1), even (1-1, 2-2), behind (0-1, 0-2, 1-2), full (3-2).
- **Pitch families:** fastball (4-seam, sinker, cutter), breaking (slider, sweeper, curveball), offspeed (changeup, splitter, knuckleball).
- **Exit velocity:** tracked balls in play that were not bunts. A missing or zero reading is left out, never counted as 0.
- **At-bats** leave out walks, hit by pitch, sacrifices and catcher's interference. A sacrifice fly counts in the OBP denominator.
- **Plate appearance statistics under a pitch filter** describe plate appearances that *ended* on such a pitch. K% "on sliders" is not the strikeout rate of every plate appearance that included a slider.

## Missing and damaged data

- A pitch with no location is left out of zone statistics. It is not treated as a ball.
- A plate appearance with no recorded result is left out of AVG, OBP, SLG, K% and BB%. Its pitches still count in pitch statistics.
- If the file has no valid count, the count is rebuilt from the calls, but only when the plate appearance starts at pitch 1 with nothing missing. The Data page says how many were rebuilt.
- Exact duplicate pitches are dropped by pitch ID. The same game exported by two systems is reported on the Data page, not merged.

## Players

Capital letters, spacing and punctuation differences join automatically. Typos, nicknames and short forms never do: the Data page lists them with the evidence for and against, and you decide. A merge applies everywhere, can be undone, and keeps the names from the files. The same name on two teams stays two players.

## Comparisons

- **Teammates** means the other hitters under the current filters, added together, without him.
- **Percentiles** rank him among hitters in the imported data who have the minimum plate appearances and enough chances. They are not NCAA or SEC percentiles. With fewer than eight eligible hitters, no percentile is shown.
- **Adjusted for count** gives teammates his own mix of counts. It is hidden when under 80% of his chances can be matched.
- **Descriptors** such as "Elevated swing-and-miss" each have a written rule. Select one to read it.
- **Similar approach** is the average gap in standard deviations across nine statistics. It describes, and does not predict.
- **Decision Differential** is heart swing rate minus chase rate. It is not a run value.

## Auto-Scout

46 checks look at each hitter by count, pitch, location, sequence and situation. A finding must pass all of these:

1. At least 10 chances, or your own higher minimum.
2. A gap of at least 12 percentage points (7 for strikeouts and walks).
3. A two-proportion test under 0.05, and a 95% range that leaves out the comparison rate.
4. For findings against his own other pitches, a gap of at least 8 points from teammates in the same direction, so a pattern everyone shows is not presented as his.

Testing thousands of combinations finds some by luck. Evidence labels account for that using the Benjamini-Hochberg false discovery rate (q): **Strong** is q up to 0.05 with 25 or more chances, **Moderate** is q up to 0.20 with 15 or more, and everything else is **Exploratory**. Pitches in one plate appearance are related, so treat the labels as a guide to what to watch, not proof. In a test that shuffles hitters at random, almost nothing is labelled Strong.

## Sequences

A sequence is consecutive tracked pitches in one plate appearance from one pitcher, with none missing between them. The result is measured on the last pitch. The comparison is his same last pitch after a different setup. The adjusted gap re-weights that to the same counts, pitcher hands and zones when there is enough data.

The files have no ball flight, so the app does not measure tunnels. It reports separation in speed, location, movement and release, and calls it that.

## Trends

Each point pools the last 10 to 100 plate appearances, or a set number of games. Nothing is drawn until the window is full. A change is described in words only when its 95% range leaves out zero. A trend says what happened, not why, and does not predict.

## What changed from version 1

Some numbers will differ slightly from version 1:

- K%, BB% and similar rates leave out plate appearances with no recorded result.
- Intentional balls, clock violations and unknown calls no longer count as takes.
- Foul tips count as misses. Bunts are left out of exit velocity statistics.
- "Previous pitch" no longer reaches across a missing pitch or a pitching change.
- Merged players count as one.
- Auto-Scout corrects for the number of comparisons, so it shows fewer and better supported findings.
