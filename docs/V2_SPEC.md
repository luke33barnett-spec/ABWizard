# ABWizard v2 overhaul — owner's specification (verbatim, except that real player names and player statistics are redacted — see the no-player-data rule)

You are working directly inside the existing ABWizard GitHub
repository, which you already have access to.

Before making changes, inspect the entire codebase, existing
architecture, database schema, statistical calculations, and
current functionality.

Create a new Git branch called abwizard-v2-overhaul to preserve
the existing working version.

Use the existing application as your foundation. Implement the
following overhaul directly in the repository, committing changes
at logical milestones.

Maintain a working build throughout development. Do not merge
into main or deploy to production until the overhaul has been
tested and I have approved it.

Complete each phase autonomously. Maintain an IMPLEMENTATION.md
checklist so progress can be resumed across context windows
without losing track of outstanding requirements.

==================================================
PROJECT OBJECTIVE
==================================================

Build an application that allows a baseball coach or analyst to
understand the following within seconds:

1. What does this hitter do well?
2. Where is this hitter vulnerable?
3. How are pitchers attacking him?
4. How does his approach change by count?
5. Which sequences cause problems?
6. Is the hitter improving?
7. What should we review in the next hitting meeting?
8. Which actual pitches support these conclusions?

The application should feel like proprietary software developed by
a professional baseball research and development department.

Prioritize statistical credibility, speed, usability, and real baseball
decision-making.

==================================================
NONNEGOTIABLE REQUIREMENTS
==================================================

- Eliminate the Google Gemini integration completely.
- Do not replace it with another external AI provider.
- Require no paid API, subscription, API key, credit card, or usage fee.
- Keep uploaded baseball data local to the browser.
- Preserve the existing DuckDB-WASM and IndexedDB architecture where
  practical.
- Preserve existing CSV support, including TrackMan and TruMedia.
- Preserve existing useful analytics and functionality.
- Preserve all existing imported data through safe migrations.
- Do not clear IndexedDB or force users to reimport files for an update.
- Preserve fall 2025 and spring 2026 data. Both are intentionally
  included in the dataset.
- Never assume that every pitch represents an official regular-season
  game.
- Do not fabricate statistics, benchmarks, data, or analytical findings.
- Never commit private team CSV files or player data to the repository.
- Maintain compatibility with the existing Vercel deployment.
- Do not deploy publicly or change deployment permissions without
  explicit authorization.
- Do not introduce unnecessary dependencies or rebuild the entire
  application in a different framework without a compelling reason.

Before changing anything, inspect the existing architecture, schema,
metric definitions, components, ingestion pipeline, and query system.

Identify reusable code and preserve working functionality.

Create a short implementation plan and then proceed autonomously.

==================================================
PHASE 1 — DATA INTEGRITY AND STATISTICAL AUDIT
==================================================

Audit every major calculation before adding new analytics.

The currently loaded browser dataset has displayed approximately:

~28.6k total pitches
~7.4k total plate appearances
108 games
36 Alabama hitter entries

The Alabama-filtered dashboard displayed approximately:

~19k pitches
~4.9k plate appearances

These values are observations from one browser session, not constants.
Do not hardcode them.

Clearly distinguish total imported data from active filtered data.

Audit:

- Plate appearance reconstruction
- Unique game identification
- Pitch deduplication
- Count reconstruction
- Missing pitch handling
- Incomplete plate appearances
- Pitch classification
- Batter and pitcher handedness
- Strike zone geometry
- Pitch coordinate orientation
- Swing classification
- Foul balls
- Foul tips
- Bunts
- Called strikes
- Strikeouts looking
- Hit by pitches
- Sacrifice flies and bunts
- Walks
- Intentional walks
- Balls in play
- Missing exit velocities
- AVG, OBP, SLG, OPS and ISO
- Hard-hit rate denominators
- Two-strike whiff rate
- First-pitch swing rate

One observed example to investigate:

[Hitter A]'s profile showed a first-pitch swing rate of
[n+1]/[d+2] while the 0-0 count matrix showed [n]/[d].

Determine whether this represents inconsistent logic or valid
differences in eligible observations. Document and explain any
legitimate difference in the interface.

Create a centralized metric registry.

Every statistic should have:

- Unique identifier
- Display name
- Abbreviation
- Plain-English definition
- Numerator
- Denominator
- Eligibility criteria
- Formatting rules
- Directionality where appropriate
- Minimum recommended sample
- Missing-data handling

All dashboards, reports, comparisons, exports, and Ask ABWizard
responses must use the same metric definitions.

Do not average individual player percentages to calculate team rates.
Aggregate eligible numerators and denominators.

Distinguish team averages including the selected hitter from teammate
averages excluding that hitter.

Clearly label whichever comparison is being used.

Add a methodology and glossary panel accessible from any page.

==================================================
PHASE 2 — PLAYER IDENTITY MANAGEMENT
==================================================

Build a player identity resolution system.

The existing data appears to contain potential duplicate identities,
including:

[four candidate duplicate-name pairs: a repeated-letter typo,
a short-form first name, a nickname, and a one-letter
misspelling — names omitted from the repository]


These are examples requiring review. Do not automatically merge them
based solely on name similarity.

Implement:

- Canonical player IDs
- Source-specific player identifiers where available
- Name normalization
- Case and whitespace normalization
- Nickname matching suggestions
- Fuzzy name matching suggestions
- Team and handedness compatibility checks
- Reviewable potential duplicate list
- Side-by-side identity comparison
- Approved merges
- Reversible merges
- Persistent alias records
- Original source-name preservation

Make sure all records associated with an approved player identity
are included in that player's calculations and reports.

Recalculate derived analytics after an identity change.

Add a Data Quality dashboard showing:

- Imported file count
- Imported games
- Unique players
- Total pitches
- Total PA
- Date coverage
- Exact duplicates removed
- Potential duplicate players
- Missing locations
- Missing pitch classifications
- Missing exit velocities
- Incomplete PA
- Unrecognized data fields
- Data quality warnings by file

Provide an exportable backup and restore workflow for local data,
identity mappings, saved reports, and preferences.

==================================================
PHASE 3 — COMPLETE VISUAL REDESIGN
==================================================

Retain the ABWizard identity and Alabama Baseball branding.

The existing dark navy and crimson direction is good.

Elevate the design into a premium sports analytics application.

Design inspiration:

- Baseball Savant's percentile visualizations
- Professional baseball scouting reports
- High-quality financial research terminals
- Modern sports performance software

Create an original interface with a consistent visual system.

Suggested dark theme:

Primary background: #090E17
Secondary background: #101827
Elevated surfaces: #172133
Borders: #263348
Primary text: #F5F7FA
Secondary text: #A6B2C4
Alabama crimson: #9E1B32
Bright crimson accent: #C72C48
Positive performance: #38C7A0
Negative performance: #F16B76
Neutral comparison: #94A3B8

Adjust colors where necessary to meet accessible contrast requirements.

Use a clean sans-serif typeface such as Inter or Geist with tabular
numbers. Bundle fonts locally if necessary.

Typography guidelines:

- Page titles around 26-32px
- Section headings around 18-22px
- Primary KPI values around 26-32px
- Standard interface text around 14-16px
- Dense table text around 13-14px
- Avoid extremely small gray text

Use consistent spacing, restrained borders, subtle hover states,
and professional transitions.

Avoid:

- Excessive gradients
- Glowing effects
- Glassmorphism
- Decorative animations
- Excessive nested cards
- Oversized branding
- Unnecessary icons
- Generic AI-dashboard aesthetics
- Making every statistic equally prominent

Create a properly designed light theme for printing and use in bright
baseball environments.

Add dark, light, and system theme preferences.

Ensure a cohesive experience across:

- 1920x1080 desktop
- 1440x900 laptop
- 1366x768 laptop
- 1024px-wide tablet
- Mobile devices

Avoid page-level horizontal scrolling. Contain wide tables inside
their own scrollable regions with sticky headers and identity columns.

==================================================
PHASE 4 — NAVIGATION AND INTERACTION
==================================================

Create a clean navigation system containing:

- Team
- Hitters
- Compare
- Auto-Scout
- Ask ABWizard
- Reports
- Data

Preserve access to all existing features.

Create a consistent global filter bar:

- Batter or team
- Pitcher handedness
- Date range
- Season or period
- Pitch type
- Minimum sample
- Additional filters
- Reset filters

Add quick date presets:

- All data
- Fall 2025
- Spring 2026
- Last 5 games
- Last 10 games
- Last 25 PA
- Last 50 PA
- Last 100 PA
- Custom period

Generate future period options dynamically from imported data.

Allow users to define their own baseball periods and game categories.

Keep fall and spring data together by default.

Make active filters obvious and maintain filter state across pages.

Display a compact summary of the active dataset and filters.

Add searchable player selection with keyboard navigation.

Allow users to favorite players and quickly access recent profiles.

Add breadcrumbs and intuitive back navigation.

Ensure every interactive element works.

==================================================
PHASE 5 — TEAM DASHBOARD
==================================================

Redesign the current Team Overview into a coaching dashboard.

The current roster table is analytically useful but visually dense.

Build the following sections.

1. TEAM PERFORMANCE SUMMARY

Display essential statistics with clear visual hierarchy:

- PA
- AVG / OBP / SLG
- OPS
- K%
- BB%
- Chase%
- Whiff%
- Heart-zone swing%
- Hard-hit%

Allow the user to expand secondary statistics.

Where appropriate, show change versus a previous equivalent period.

2. TEAM INSIGHTS

Generate up to three meaningful, evidence-supported findings:

- Biggest improvement
- Most notable emerging concern
- Most distinctive approach tendency

Do not force a finding when the evidence is insufficient.

Each finding must link to the underlying data.

3. INTERACTIVE APPROACH MAP

Create an interactive scatterplot.

Default configuration:

X-axis: Chase%
Y-axis: Heart-zone Swing%
Bubble size: PA
Bubble color: Hard-Hit%

Display team-average reference lines and label quadrants.

Preferred approach:
Low chase and high heart-zone aggression.

Other quadrants should describe observed tendencies without
overstating whether they are good or bad.

Allow selectable axes including:

- Chase%
- Whiff%
- Zone contact%
- K%
- BB%
- Heart-zone swing%
- First-pitch swing%
- Two-strike contact%
- Hard-hit%
- Average exit velocity
- OPS
- ISO

Support:

- Hover details
- Player labels
- Selected-player highlighting
- Minimum-sample controls
- Click to open profile
- Compare selected players
- Download chart as PNG
- Accessible table equivalent

4. ROSTER TABLE

Retain the sortable roster table.

Add column presets:

- Overview
- Plate discipline
- Contact
- Power
- Two-strike approach
- Situational
- Advanced
- Custom

Allow columns to be hidden, reordered, and saved.

Provide a compact mode and detailed mode.

The current numerator/denominator display should remain available,
but users should be able to hide it for a cleaner presentation.

Use color meaningfully.

A higher strikeout rate and a higher hard-hit rate should not
receive identical evaluative coloring.

For descriptive statistics such as swing rate, use neutral directional
comparisons unless a defensible target is specified.

Add sticky player names, sticky headers, clear sorting indicators,
and filter-aware CSV export.

==================================================
PHASE 6 — INDIVIDUAL HITTER PROFILES
==================================================

Create a premium individual hitter profile.

The top of the page should immediately communicate who the hitter is,
how much data exists, and what distinguishes his approach.

Include:

- Player name
- Batting side
- Games
- PA
- Pitches
- Active date range
- Current filters
- Compare button
- Generate Report button
- Favorite button

Use a concise summary row instead of eleven equally prominent cards.

Create these profile sections:

1. Overview
2. Plate Discipline
3. Counts
4. Freeze Report
5. Sequencing & Tunnels
6. Situational
7. Zone
8. Trends
9. Auto-Scout
10. PA Log

Use grouped navigation if necessary to avoid overcrowding.

Preserve existing functionality within each section.

==================================================
PHASE 7 — HITTER DNA
==================================================

Build a visually compelling Hitter DNA panel on every hitter profile.

Create horizontal percentile bars for:

- Chase avoidance
- Zone contact
- Overall contact
- Two-strike contact
- Heart-zone aggression
- Hard-hit rate
- Walk rate
- Strikeout avoidance
- Exit velocity where available

Display:

- Actual statistic
- Team or teammate reference
- Percentile among eligible hitters
- Sample size
- Metric explanation

Use a visible 0-100 scale with a midpoint reference.

Make it clear that these are percentiles among eligible hitters in
the imported dataset.

Never label them as NCAA, SEC, or national percentiles unless that
comparison dataset actually exists.

Display the number of qualifying hitters in the comparison group.

Handle ties consistently.

Suppress misleading percentiles when the comparison group or
individual sample is too small.

Create rule-based player descriptors such as:

- Selective power hitter
- Aggressive early-count hitter
- High-contact profile
- Strong two-strike contact
- Elevated chase tendency
- Passive in damage counts
- High-impact contact
- Breaking-ball vulnerability

Each descriptor must have transparent qualification criteria,
supporting metrics, and appropriate sample requirements.

Allow a hitter to have multiple complementary traits.

Avoid assigning labels when the necessary data is unavailable.

Do not create an opaque overall player grade.

==================================================
PHASE 8 — SWING DECISION ANALYSIS
==================================================

Build an advanced swing decision section.

Analyze the hitter's ability to distinguish between pitches worth
attacking and pitches worth taking.

Create a decision breakdown using established zone definitions:

- Heart
- Shadow
- Chase
- Waste

Where the source data supports those definitions.

Show:

- Swing rate by zone
- Take rate by zone
- Whiff rate by zone
- Contact rate by zone
- Hard-hit rate by zone
- Count-specific differences
- Pitch-type differences
- Pitcher handedness differences

Create a four-part decision summary:

- Heart-zone swings
- Heart-zone takes
- Out-of-zone swings
- Out-of-zone takes

Do not assume every in-zone take is a mistake or every
out-of-zone swing is incorrect.

Account for count context, particularly two-strike protection.

Create a transparent optional descriptive metric:

Decision Differential =
Heart-zone Swing% minus Chase%

Report this in percentage points.

Explain that this is a descriptive separation between aggression
in the heart and aggression outside the zone.

Do not market it as a validated run-value model.

Add a count-adjusted comparison against teammates.

Include an interactive chart showing where a hitter takes hittable
pitches and where he expands the zone.

==================================================
PHASE 9 — COUNT MATRIX ENHANCEMENTS
==================================================

Preserve the existing count matrix.

It is one of the strongest features in the application.

Upgrade it with:

- Larger primary values
- Cleaner count labels
- Better contrast
- Consistent cell dimensions
- Clear sample-size indicators
- Team comparison toggle
- Raw value versus differential toggle
- Small-sample shading
- Interactive drilldowns

Retain existing supported metrics and add where appropriate:

- Zone swing%
- Heart-zone swing%
- Contact%
- Called strike%
- Exit velocity
- Pitch-type distribution
- Next-pitch distribution

Clicking any count should open a contextual analysis panel showing:

- Pitch types received
- Pitch locations
- Swing decisions
- Outcomes
- Count transitions
- Matching plate appearances
- Comparison to teammates

Clearly distinguish statistics calculated on pitches in a count
from eventual outcomes of plate appearances that reached that count.

Add an optional count-flow visualization showing how frequently the
hitter transitions into favorable and unfavorable counts.

Avoid double-counting plate appearances when repeated two-strike
foul balls occur.

==================================================
PHASE 10 — ZONE VISUALIZATIONS
==================================================

Create professional interactive strike-zone graphics.

Support:

- 3x3
- 5x5
- Heart / Shadow / Chase / Waste
- Individual pitch locations
- Smoothed heatmap where statistically appropriate

Available metrics:

- Pitch frequency
- Swing%
- Take%
- Chase%
- Whiff%
- Contact%
- Called strike%
- Hard-hit%
- Average exit velocity
- Results on contact

Allow filtering by:

- Count
- Pitch type
- Velocity range
- Pitcher handedness
- Date range
- Outcome
- Two-strike situations

Include a clearly labeled catcher or pitcher perspective.

Verify coordinate orientation using the actual source schema.

Support batter-relative inside and outside analysis.

Account for switch hitters using the batting side recorded on the
individual pitch where available.

Include:

- Visible home plate
- Strike-zone boundary
- Appropriate color legend
- Raw sample sizes
- Individual pitch hover information
- Clickable region drilldowns
- Side-by-side comparison maps

Do not display missing pitch coordinates as zero.

Do not smooth sparse samples into misleading heatmaps.

==================================================
PHASE 11 — SEQUENCING AND TUNNEL ANALYSIS
==================================================

Make sequencing a signature feature of ABWizard.

Preserve existing sequence analysis and improve its usability.

Add an interactive Sequence Explorer.

Allow users to construct two- and three-pitch sequences.

Each pitch can be filtered by:

- Pitch type
- Pitch family
- Velocity
- Location
- Count before pitch
- Swing or take
- Outcome
- Pitcher handedness

Example:

Pitch 1: Fastball, 92+ mph
Pitch 2: Slider, low and away
Situation: Two strikes before pitch 2

Return:

- Matching occurrences
- Swing%
- Chase%
- Whiff%
- Contact%
- Hard-hit%
- Average exit velocity
- Final PA outcomes
- Matching pitch and PA list

Allow comparison against equivalent target pitches when they were
not preceded by the specified setup.

Control for count, pitch type, handedness, and location when enough
data is available.

Clearly explain the comparison group and remaining limitations.

Calculate:

- Velocity separation
- Horizontal location separation
- Vertical location separation
- Movement differences where available
- Release-point differences where available

Only calculate true tunnel metrics if the dataset supports reliable
trajectory reconstruction.

If the necessary trajectory data is missing, label the visualization
as pitch-pair separation or a sequencing proxy.

Never imply that plate-location proximity alone establishes tunneling.

Never construct sequences across plate appearances, pitchers, or
missing intermediate pitches without explicit handling and disclosure.

Add a visual sequence display with numbered pitches showing their
locations within the strike-zone view.

==================================================
PHASE 12 — TRENDS AND PLAYER DEVELOPMENT
==================================================

Create a comprehensive trend-analysis section.

Provide rolling windows of:

- 10 PA
- 25 PA
- 50 PA
- 100 PA
- 5 games
- 10 games
- Custom window

Support trends for:

- Chase%
- Whiff%
- Contact%
- Zone contact%
- First-pitch swing%
- Heart-zone swing%
- K%
- BB%
- Hard-hit%
- Average exit velocity
- OPS
- Decision Differential

Show eligible sample sizes and rolling-window definitions.

Allow users to compare:

- Fall versus spring
- First half versus second half
- Recent versus previous equivalent window
- Custom date ranges
- Before versus after a selected date

Add optional locally stored coaching annotations so an analyst can
mark an approach adjustment, mechanical change, or practice emphasis.

Generate descriptive trend summaries.

Avoid claiming a coaching intervention caused a statistical change
without supporting evidence.

Clearly distinguish observed changes from predictions.

==================================================
PHASE 13 — PLAYER COMPARISON
==================================================

Create a dedicated Compare page.

Allow comparison of two to four hitters.

Include:

- Side-by-side statistical summaries
- Percentile bars
- Plate discipline comparison
- Count matrix comparisons
- Zone heatmaps
- Pitch-type results
- Two-strike performance
- Sequence vulnerability
- Rolling trends

Allow comparison of one hitter across two different time periods.

Use shared filters by default and allow independent filters where
clearly labeled.

Add an option to find hitters with similar approach profiles.

Use a transparent standardized distance calculation across selected
metrics with minimum sample requirements.

Show which metrics make hitters similar and which distinguish them.

Do not describe similarity as a prediction of future performance.

==================================================
PHASE 14 — AUTO-SCOUT OVERHAUL
==================================================

The existing application advertises 31 parameterized SQL probes
over enriched_pitches.

Inspect and preserve useful existing probes.

The team-wide scan needs a thorough performance audit.

During review, browser interaction became unavailable after initiating
the full sequence scan.

Investigate:

- Main-thread blocking
- Excessive SQL execution
- Redundant scans
- Large intermediate result sets
- Expensive joins
- Repeated calculations per player
- Excessive rendering
- Unbounded memory use

Move expensive operations into workers where appropriate.

Batch equivalent queries, precompute reusable data, and cache results
using the dataset version and active filter state.

Provide:

- Visible progress
- Completed checks
- Total checks
- Cancel scan
- Partial results where useful
- Error recovery
- Cached previous scans
- Individual and team scan options

Create a visually clean scouting results page.

Group findings into:

- Swing decisions
- Count tendencies
- Freeze tendencies
- Pitch-type vulnerabilities
- Chase triggers
- Velocity vulnerabilities
- Sequence tendencies
- Contact quality
- Positive strengths
- Recent changes

Each finding should include:

1. Plain-English headline
2. Exact observed rate
3. Numerator and denominator
4. Comparison rate
5. Difference in percentage points
6. Sample-size warning when applicable
7. Evidence quality
8. Matching pitches
9. Matching plate appearances
10. Suggested coaching review

Rank findings using a documented combination of effect magnitude,
sample strength, and frequency of opportunity.

Avoid elevating extremely small samples simply because the observed
percentage is extreme.

Use appropriate statistical uncertainty calculations for rates,
such as Wilson intervals.

Consider multiple-comparison correction when reporting formal
statistical significance across many probes.

Treat overlapping sequences and repeated observations carefully.

Do not use the word significant casually.

Separate exploratory signals from stronger findings.

Avoid presenting descriptive correlations as causal conclusions.

==================================================
PHASE 15 — REPLACE GEMINI WITH LOCAL ASK ABWIZARD
==================================================

This is the highest-priority functional requirement.

Remove all Gemini dependencies, routes, SDK integrations, environment
variables, prompts, and outdated interface copy after confirming they
are no longer needed elsewhere.

Replace them with a completely local deterministic baseball analytics
question engine.

No LLM.
No external API.
No API key.
No paid services.
No sending baseball data to third parties.

The existing DuckDB database must be the source of truth.

Create a modular architecture equivalent to:

- Metric registry
- Baseball vocabulary and synonyms
- Player entity resolver
- Intent classifier
- Filter parser
- Structured query representation
- Validated SQL query builder
- Local query executor
- Statistical comparison engine
- Response template engine
- Chart selector
- Evidence and drilldown provider

Adapt module names to the existing project structure.

The engine should parse natural-language baseball questions into
structured operations.

Supported intents should include:

- Individual statistic lookup
- Team statistic lookup
- Leaderboards
- Player comparisons
- Player versus team comparisons
- Pitch-type splits
- Count splits
- Handedness splits
- Zone splits
- Velocity splits
- Date comparisons
- Rolling trends
- Sequence analysis
- Scouting summaries
- Strengths and weaknesses
- Definitions and methodology
- Matching pitch and PA searches

Support baseball terminology and aliases including:

- Chase, expand, fish, swing outside the zone
- Whiff, swing and miss, miss rate
- Freeze, take in the zone
- Punchouts, strikeouts, K rate
- Free passes, walks
- Heaters, fastballs, four-seamers
- Sliders, breaking balls, offspeed
- Righties, RHP
- Lefties, LHP
- Two strikes, 2K
- First pitch, 0-0
- Full count, 3-2
- Ahead, behind, even counts
- Low and away
- Up and in
- Heart of the plate
- Last 50 PA
- Since a specified date
- Over 92 mph
- Minimum 100 PA

Use exact player matching first, then approved aliases, then carefully
controlled fuzzy matching.

Ask the user to choose when multiple players are plausible.

Never silently select the wrong hitter.

Support compound questions containing multiple compatible metrics.

Examples the system should be able to answer:

1. Who has the lowest chase rate on the team with at least 100 PA?

2. How does [Hitter B] compare to the team in plate discipline?

3. What is [Hitter A]'s whiff rate against sliders?

4. How often does [Hitter C] take fastballs in the heart of
   the zone?

5. Who has the highest two-strike contact rate?

6. Compare [Hitter D] and [Hitter E] against left-handed pitching.

7. Which hitters chase breaking balls below the zone most often?

8. What happens to [Hitter F]'s approach with two strikes?

9. Which hitters have improved their chase rate over their last
   50 plate appearances compared with the previous 50?

10. Who swings most frequently in 3-1 counts?

11. What is Alabama's whiff rate on fastballs above 94 mph?

12. What sequences produce the most whiffs for [Hitter A]?

13. Show me every plate appearance in which a hitter struck out
    looking on a fastball.

14. What are this hitter's strongest and weakest pitch types?

15. Which hitters have high hard-hit rates but low contact rates?

16. Compare fall 2025 to spring 2026.

17. Which hitters are most aggressive on first-pitch strikes?

18. Who freezes most frequently on two-strike pitches in the zone?

19. What is the difference between freeze rate and chase rate?

20. Generate a scouting report for the selected hitter.

Build a large automated test suite covering these questions and
multiple alternate phrasings.

Do not hardcode answers, player statistics, or names into the
production engine.

Resolve player names and available values from the actual dataset.

Use a typed intermediate query representation.

For example, a question asking for the highest chase rate against
sliders with at least 100 PA might resolve to:

{
  "intent": "leaderboard",
  "metric": "chase_rate",
  "pitchTypes": ["Slider"],
  "minimumOverallPA": 100,
  "sort": "descending",
  "limit": 10
}

Distinguish overall PA qualification from metric-specific eligible
opportunities.

Use a strict allowlist for tables, columns, operators, and metrics.

Parameterize user-provided values.

Never execute arbitrary user-entered SQL.

Support follow-up questions through stored structured query context.

Example:

User: What is [Hitter A]'s chase rate?
User: What about against sliders?
User: Now only against lefties.
User: Compare that to [Hitter D].

Display active follow-up filters and provide a reset action.

Every answer should include:

- Concise written answer
- Actual calculated values
- Numerators and denominators
- Applied filters
- Appropriate comparison
- Chart or table when useful
- Sample warning
- View matching pitches
- View calculation
- Suggested follow-up questions

Use varied but deterministic sentence templates.

For unsupported questions, explain the limitation and offer relevant
supported alternatives.

Never invent an answer.

Provide a visual query builder alongside the question box.

The builder should allow users to select:

- Player or team
- Metric
- Pitch type
- Count
- Handedness
- Zone
- Velocity
- Date range
- Minimum sample
- Comparison group
- Sort direction

The text interface and query builder must share the same underlying
query representation.

When a question cannot be fully parsed, populate the recognized
fields and request clarification for the remaining fields.

Add autocomplete, example questions, recent questions, saved
questions, and keyboard navigation.

Market this feature as Ask ABWizard.

Include a small statement saying:

"Calculated directly from your imported pitch data."

Do not misrepresent the engine as generative AI.

==================================================
PHASE 16 — AUTOMATED SCOUTING REPORTS
==================================================

Build professional one-page hitter development reports.

Allow generation from any hitter profile.

Report sections:

- Player name and batting side
- Date range and sample
- Statistical summary
- Hitter DNA percentile bars
- Primary strengths
- Primary development opportunities
- Count tendencies
- Pitch-type breakdown
- Chase and freeze locations
- Two-strike approach
- Most relevant sequence findings
- Recent development trends
- Suggested video review opportunities
- Coach notes

Generate written sections using the deterministic findings engine.

Limit each section to its most meaningful findings.

If evidence is insufficient, omit the finding or explicitly say so.

Each report should distinguish:

Observed tendency
Supporting evidence
Suggested area of review

Create:

- Print-optimized light theme
- Letter-size layout
- PDF export through a reliable free local method
- Optional detailed multi-page report
- PNG export for selected charts
- Team-wide report generation
- Locally saved reports and notes

Avoid clipped charts, split headings, awkward page breaks, and
unnecessary navigation in exported reports.

Include an optional confidential team-use footer.

==================================================
PHASE 17 — PRESENTATION MODE
==================================================

Build a dedicated presentation mode designed for displaying the
application on a television or projector during a baseball meeting.

Features:

- Larger typography
- Increased contrast
- Simplified navigation
- Hidden secondary controls
- Fullscreen support
- Chart enlargement
- Keyboard navigation
- Previous and next hitter controls
- Easily accessible comparison view
- Clear active filter summary
- Exit presentation mode button

Create a guided presentation workflow:

1. Team performance overview
2. Interactive approach map
3. Selected hitter DNA
4. Count matrix
5. Swing decision visualization
6. Pitch sequencing
7. Automated scouting findings
8. Ask ABWizard
9. Finished scouting report

Allow users to save a presentation sequence locally.

Provide a pre-presentation readiness check confirming:

- Data is loaded
- Correct dataset is selected
- Date range is correct
- Saved filters are valid
- Required visualizations work
- No AI credentials are required
- Local database is ready
- Relevant scans are cached
- Export functionality is available

The existing deployment appears to require Vercel authentication
when accessed from a fresh browser.

Document how browser-local storage and deployment origins affect
access to existing imported data.

Do not disable access protection.

Make it easy to prepare a presentation on another authorized machine
through an explicit local backup and restore workflow.

==================================================
PHASE 18 — PERFORMANCE AND RELIABILITY
==================================================

Optimize for realistic baseball datasets.

Test with approximately:

- 30,000 pitches
- 100,000 pitches
- 500,000 pitches

Use synthetic fixtures where real data is unavailable.

Performance targets on the documented test machine:

- Immediate visual feedback for interactions
- Typical cached dashboard queries under 250ms
- Typical individual profile changes under 500ms
- Most supported local questions under one second
- Nonblocking team-wide scans with visible progress
- No unnecessary full database reloads

Measure actual results and document any unmet targets.

Implement:

- Query caching
- Correct cache invalidation
- Worker-based processing where appropriate
- Efficient data aggregation
- Virtualized large tables where needed
- Cancellation of obsolete requests
- Loading skeletons
- Recovery from malformed CSVs
- Helpful empty states
- Safe IndexedDB version upgrades
- Storage quota warnings
- Graceful error handling

Ensure the application remains usable if external network requests
are unavailable after necessary local assets are available.

Where practical, bundle required runtime assets locally.

==================================================
PHASE 19 — TESTING AND VALIDATION
==================================================

Create automated tests covering:

- Every core metric
- Numerator and denominator eligibility
- Pitch classification
- Missing data
- Duplicate imports
- Identity merges and reversals
- Count reconstruction
- Plate appearance reconstruction
- Sequence boundaries
- Zone orientation
- Switch hitters
- Rolling windows
- Player comparisons
- Percentiles
- Question parsing
- Follow-up question context
- Unsupported questions
- Empty results
- SQL parameterization
- Filter persistence
- Local storage migration
- Report generation

Create a small deterministic baseball fixture where expected results
can be independently calculated by hand.

Verify that every metric matches across:

- Team dashboard
- Individual profile
- Compare page
- Auto-Scout
- Ask ABWizard
- Exported reports

Test navigation and layout at multiple screen sizes.

Take before-and-after screenshots of important pages.

Run the repository's build, lint, type checking, and test commands.

Fix issues introduced during implementation.

Do not claim a test passed unless it was actually executed.

==================================================
IMPLEMENTATION PRIORITIES
==================================================

Priority 0 — Required before presentation

1. Remove Gemini.
2. Implement reliable local Ask ABWizard.
3. Audit statistical calculations.
4. Resolve player identity issues through a reviewable workflow.
5. Fix team-wide Auto-Scout performance.
6. Protect existing imported data.
7. Improve date and dataset clarity.

Priority 1 — Core presentation improvements

8. Complete visual redesign.
9. Team dashboard and interactive approach map.
10. Hitter DNA.
11. Improved individual profiles.
12. Automated scouting reports.
13. Presentation mode.

Priority 2 — Advanced analytical capabilities

14. Interactive sequence explorer.
15. Player comparison.
16. Rolling trends.
17. Advanced strike-zone analysis.
18. Swing decision analysis.

Execute all phases in sequence, maintaining a working application
throughout.

Avoid building a collection of partially functional features.

If repository limitations affect a proposed feature, implement the
best statistically defensible version supported by the available
data and document the limitation.

==================================================
FINAL DELIVERABLES
==================================================

When implementation is complete, provide:

1. Summary of improvements.
2. List of major files changed.
3. Explanation of the local question engine.
4. Supported question examples.
5. Statistical methodology documentation.
6. Data migration and backup instructions.
7. Before-and-after screenshots.
8. Actual performance benchmarks.
9. Test results.
10. Remaining limitations.
11. Instructions for running locally.
12. Instructions for deploying through the existing Vercel workflow.
13. A recommended five-minute presentation walkthrough.

Do not stop at the planning stage.

Begin by inspecting the existing codebase and identifying the
architecture, data pipeline, query engine, and current statistical
definitions. Then begin implementation.
