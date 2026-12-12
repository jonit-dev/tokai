# PRD-004 — Leaderboard: a fair weekly score against your own past weeks

**Status:** DONE
**Priority:** P2 — planned feature work; AC-1 to AC-6 done.
**Complexity:** 6 (MEDIUM)
**Owner:** João (agent: Claude Code)
**Depends on:** None

## Context

João wants a gamified Leaderboard tab (mockup, 2026-12-10): standing, league, XP, streak, a pace gauge, a ranked table and achievements. Tokai is local-only and read-only. It has no server, no accounts and no uploads.

Facts from the code:

- Analytics views are card boards: `CARD_VIEWS` and `defaultLayout()` in `src/lib/layout.ts:163`, `AnalyticsSection` in `src/lib/types.ts:247`, rendered by `Board` in `src/features/analytics/AnalyticsView.tsx:276`.
- Token history: `getUsageHistory()` (`src/lib/history.ts:14`) returns 30 days (`HISTORY_DAYS`) of 15-minute `HourBucket`s with input, output, cache read, cache write and requests per tool.
- Leaks: `UsageHistory.leaks` lists Claude and Codex sessions over a Checkup threshold, with `lastAt` and a price-ratio `weight` (`stats.rs:64`: input + 1.25 cache write + 0.1 cache read + 5 output). Only Claude and Codex have leak data.
- Meter: `src/lib/burn.ts:5` says "Tokai keeps no meter history". The live snapshot gives each weekly limit's used % now. `weeklyOf()` picks a tool's overall weekly limit. `projectWeekly()` projects the used % at the reset.
- The snapshot refreshes every 5 minutes (`DEFAULT_REFRESH_MS`, `src/App.tsx:43`). Each complete snapshot passes `saveSnapshot` (`src/App.tsx:89`).

Consequence: the used % of a closed window is lost unless Tokai records it while the window is open.

## Solution

A new Analytics view, **Leaderboard**, that ranks the user's own weeks by one fair score (0–100).

### Fairness rules (the core requirement)

| # | Rule | How the score meets it |
|---|---|---|
| F1 | Plan-size neutral | Pace is a percent of your own limit. Efficiency is a share of your own tokens. Pro and Max users with the same behavior get the same score. |
| F2 | Volume neutral | No part of the score grows with token count. Tokens show as a stat only. |
| F3 | Rhythm neutral | Pace scores only the outcome: used % at the reset and hours locked out. Weekday-only work is not penalized against an even line. |
| F4 | Missing data is excluded, not zero | A part without data drops out and the other part takes its weight. Estimated values carry an "estimated" label. |
| F5 | Minimum sample | A week ranks only with requests on at least 2 days. Otherwise it is a rest week: no score, and the streak pauses but does not break. |
| F6 | Tool-mix neutral | Each tool counts by its share of weighted tokens (Checkup's price-ratio unit). A rarely used second plan barely moves the score. |
| F7 | Transparent | Each score shows its formula and inputs on hover (`InfoTip`). |
| F8 | One formula for all weeks | Tokai stores score inputs, never scores. A formula change rescores every week the same way. |

### Score

- **Pace P** for one weekly window: `P = min(100 × used% / FULL_USE, 100) × (1 − lockedHours / windowHours)`, with `FULL_USE = 90`. Example: 90% or more used by the reset with no lockout gives 100. 100% used 2 days early in a 7-day window gives 71. 60% used gives 67. The week's P is the weighted-token average of the windows that ended in that week. (Changed in review, see below: the first version credited up to 100%.)
- **Clean C**: `C = 100 × (1 − leakWeight / weight)` for Claude and Codex tokens in the week. A leak session's weight is its whole lifetime, so it is split by time across the weeks between its `firstAt` and `lastAt` (`leakShare`). `weight` uses the same price ratios as `stats.rs:64`.
- **Week score S** = `0.6 × P + 0.4 × C`, renormalized when one part is missing (F4).
- **Current week**: P uses `projectWeekly()` for open windows, labeled "projected".

### Game layer

- **XP**: each ranked week adds `10 × S`. XP never goes down.
- **League** from the mean S of the last 4 ranked weeks: Bronze < 50, Silver ≥ 50, Gold ≥ 65, Platinum ≥ 80, Obsidian ≥ 90, Token Legend ≥ 95. It can drop. The card shows the gap to the next league.
- **Streak**: consecutive ranked weeks with S ≥ 70. Rest weeks pause it.
- **Achievements** (5): Quota Sniper (a window read at its reset, not estimated, ends at ≥ FULL_USE used with 0 locked hours), Clean Sheet (C = 100 in a ranked week), Pacemaker (P ≥ 90 for 3 ranked weeks in a row), Personal Best (S beats every earlier week), On Fire (4-week streak).

### Cards (one Board view, default layout)

- top, one row of three as in the mockup: **Your standing** (league badge art, XP, streak, progress to the next league, this week's S, earned achievements), **Efficiency** (clean share and leak share as bars, a link to Checkup), **Pace** (semicircle gauge, reuses the arc helpers in `BurnGauge.tsx`, best week as a tick).
- bottom: **Your weeks** table (rank with medals, week, league, S, P · C, tokens, XP (closed weeks only), achievements; the current week sits at its projected place, highlighted, "in progress"), then **Achievements** (five tiles).

### Data flow

```mermaid
flowchart LR
  Snap[complete snapshot, App.tsx:89] --> Rec[recordReadings]
  Rec --> Store[(localStorage tokai.leaderboard.v1)]
  Hist[getUsageHistory, 30 days] --> Inputs[weekInputs]
  Store --> Inputs
  Inputs --> Freeze[closed week inputs frozen into Store]
  Inputs --> Score[score, league, streak, badges]
  Score --> View[Analytics → Leaderboard cards]
```

- `recordReadings(snapshot)` keeps, per weekly window (tool, limit name, end): the last used % and its time, and the first time it reached 100%.
- When Tokai was not running near a reset, the final % is the last reading plus the tokens after it, converted with the window's own %-per-token ratio (`burn.ts` method). It is labeled "estimated".
- When a week closes, its inputs (per window: used %, locked hours, weight, estimated flag; clean weights; active days; tokens) are frozen into the store. History older than 30 days is then not needed.
- Backfill on first launch: the weeks still in the 30-day history get C from history and an estimated P from tokens × the current window's ratio. They are labeled "estimated".

## Non-Goals

- Global ranking, friends, squads, uploads or accounts (Decision 1).
- A "Model Meta" tab: Analytics → Models already shows model share.
- Notifications for badges or leagues: alerts stay in `src-tauri/src/alerts.rs`.
- Any change to the quick panel or to Rust.
- A new step in the site demo tours.

## Acceptance Criteria

- [x] AC-1 [local]: Analytics sidebar → Leaderboard shows the 5 cards with real figures (standing, pace, efficiency, achievements, your weeks) in the browser preview and in the Linux app. — proof: screenshots in `~/Downloads/tokai-leaderboard/` — Evidence (2026-12-10): preview `01`–`03`, Linux app on real Claude/Codex/Antigravity data `04-linux-app-real-data.png`, `05-linux-app-real-weeks.png`.
- [x] AC-2 [local]: Fairness F1–F6 and F8 hold: same behavior on a 2× limit gives the same S; 2× every token count gives the same S; 5-day and 7-day work with the same final % and no lockout give the same P; a missing part renormalizes; a 1-day week is a rest week and the streak survives it. — proof: `node --import tsx --test src/lib/leaderboard.check.ts` — Evidence: `leaderboard.check.ts` passes; red-green: PACE_SHARE 0.5 plus no 2-day rule fails 5 checks.
- [x] AC-3 [local]: A closed window keeps its recorded final % and score after an app restart. — proof: `leaderboard.check.ts` recorder test + restart of the Linux app — Evidence: Linux app, Claude weekly window closed 23:00 with 31% stored (read 22:59:47); after a restart the reading and all 3 frozen weeks are identical.
- [x] AC-4 [local]: Hover on any score shows its formula and inputs. Estimated and projected values say so. — proof: screenshot — Evidence: `03-preview-score-formula-tooltip.png`; estimated/projected labels in rows and the Pace pill.
- [x] AC-5 [local]: A layout saved by an older Tokai loads and gains the Leaderboard view. — proof: `node --import tsx --test src/lib/layout.check.ts` — Evidence: `layout.check.ts` passes; red-green without `restoreMissing`.
- [x] AC-6 [local]: `npm run check` passes. — proof: `npm run check` — Evidence: `npm run check` exit 0 (29/29 unit files).

## Integration Ledger

| Capability | Reachable consumer/trigger | Replaces / disposition | Evidence |
|---|---|---|---|
| Leaderboard view | Sidebar view button → `AnalyticsView` `Board` (section `leaderboard`) → `cardFor` → Leaderboard cards | New | AC-1 |
| Meter recorder | `refreshSnapshot` → `saveSnapshot` site (`src/App.tsx:89`) → `recordReadings` | New | AC-3 |
| Score inputs | `getUsageHistory` (`src/lib/history.ts:14`) buckets + leaks → `weekInputs` | Reuses history and `burn.ts` | AC-2 |

## Maintainer review (2026-12-12)

Changes pushed on top of the contributor's branch by the maintainer (rsaz, with Claude Code). Each is covered by `leaderboard.check.ts`.

| # | Finding | Change |
|---|---|---|
| R1 | Pace rewarded burning a limit to 100% at the reset: an incentive to spend quota for the score, against Checkup's waste targets, and easy to game once a global board exists. | `FULL_USE = 90`: a limit at 90% or more by its reset, never locked out, earns full pace. The last 10% earns nothing. The Pace card says so. |
| R2 | A leak session's weight (its lifetime, `stats.rs`) was put whole into the week of its `lastAt`, so one long session could zero a week's Efficiency while the weeks it ran in looked clean. | `leakShare` splits the weight by time across `[firstAt, lastAt]`; each week counts the sessions that overlap it. |
| R3 | Badges could be earned on estimated readings (backfill, or Tokai not running near the reset). | Quota Sniper needs a window read at its reset (`!estimated`). The global board (PRD-005) takes measured weeks only. |
| R4 | The in-progress row showed XP it has not earned. | XP shows on ranked (closed) weeks only; the current row shows "–" with a tooltip. |
| R5 | Cache hit was about 98% for nearly every Claude Code user, so it told nothing and confused the Efficiency card. | Removed from the card, the table and the stored inputs. |
| R6 | Branch was 48 commits behind `main` with conflicts in `App.tsx` and `AnalyticsView.tsx`. | Merged `main`; kept main's refresh schedule, sidebar menu button and `legendSources` with the Leaderboard heading and recorder. |

Decided by the maintainer: the name stays **Leaderboard** (a global board is planned, PRD-005); the `tokai.leaderboard.v1` storage is an approved exception to "no history of its own" (AGENTS.md). Left for the release: a Leaderboard tour on the landing page (`site/demo.js` plus a `figure.demo` in `site/index.html`). The demo is built from the latest stable tag, so a tour added before the release that carries the view would point at a view the demo does not have yet.

## Decisions

- 2026-12-10 (João): solo competition against the user's own past weeks. No server, no uploads, no accounts.
- 2026-12-10 (João): XP comes from pace accuracy and efficiency. Token volume is a stat only, never score.
- 2026-12-10 (João): the efficiency measure must be fair. Rules F1–F8 implement this.
- 2026-12-10 (João, on agent pushback): cache-hit rate is a stat only, not score. Reasons: (1) a long session that does not compact re-reads its whole context each turn, so its cache-hit rate rises with the same bloat Checkup flags as a leak; (2) tools report cache differently, and some report none. The Clean part (C) measures waste directly.
- 2026-12-10 (agent): Tokai stores score inputs (final used % per window, locked hours, weights). This is derived results, not token history, so the accounting rule "never stored by Tokai as its own history" still holds. AGENTS.md gets one line that says so.
- 2026-12-10 (agent): storage is `localStorage` key `tokai.leaderboard.v1`, the same pattern as `tokai.snapshot.v1`. Entries older than 52 weeks are dropped.
- 2026-12-10 (agent): the score week is the local calendar week, Monday 00:00 to Monday 00:00. A tool window counts in the week where it ends.
- 2026-12-10 (João): the layout follows his mockup (three cards across the top, ranked table with medals below) and uses his league badge art, which adds a sixth league, Token Legend (agent: at a mean of 95).
- 2026-12-10 (agent): nothing freezes while the snapshot still has `pending` tools (a first launch): the live weekly limits drive the backfill, so a week frozen without them would lose its pace for good. Found in the browser preview.
- 2026-12-10 (agent): XP, league, streak and badges count closed weeks only. The current week shows its projected S and its projected place in the table, but earns nothing until it closes.
- 2026-12-10 (agent): pre-existing, out of scope: Codex history before about Nov 27 is empty in Usage 30D too, although logs exist; the Leaderboard follows the same history. Separate issue.
- 2026-12-10 (agent): the TypeScript `weight` repeats the price ratios of `stats.rs:64`. Both places carry a comment that names the other. A second copy is cheaper than a change to the history IPC contract.

## Execution Phases

#### Phase 1: Fair score engine and meter recorder
**Status:** DONE
**Files:** `src/lib/leaderboard.ts` (new: week bounds, store, `recordReadings`, `weekInputs`, freeze), `src/lib/leaderboardScore.ts` (new: score, league, streak, badges; split out for the 350-line cap), `src/lib/leaderboard.check.ts` (new), `src/App.tsx` (one `recordReadings` call beside `saveSnapshot`).
**Implementation:** pure functions with no runtime imports, like `burn.ts`, so `node --test` runs them. The store read and write take a storage argument, so the check uses an in-memory store. Bad or unknown stored data is dropped, never thrown.
- [x] Fairness rules hold on fixtures — proof: `node --import tsx --test src/lib/leaderboard.check.ts` — covers AC-2. Evidence (2026-12-10): pass 1, fail 0; red-green: PACE_SHARE 0.5 plus no 2-day rule fails 5 checks.
- [x] Recorder keeps the final reading, freezes closed weeks and survives a reload of the store — proof: same check, recorder cases — covers AC-3 logic. Evidence: recorder, freeze, 10-weeks-later and 52-weeks-later cases pass.

#### Phase 2: Leaderboard view
**Status:** DONE
**Files:** `src/lib/types.ts` (`AnalyticsSection` += `leaderboard`), `src/lib/layout.ts` (view, 5 card ids, titles, default layout), `src/features/analytics/Leaderboard.tsx` (new: 5 cards), `src/features/analytics/AnalyticsCards.tsx` (`cardFor` cases), `src/features/analytics/BurnGauge.tsx` (export the arc helpers), styles, `src/mocks/history.ts` (leaks spread over 4+ weeks for the preview), `src/features/analytics/LeaderboardWeeks.tsx` and `leaderboardTips.ts` (new: table, achievements, tooltip text; 350-line cap), `src/assets/leagues/*.webp` (new: six league badges cropped from João's art), `src/components/InfoTip.tsx` (children as the trigger, so a score explains itself).
**Implementation:** theme tokens only, no hard-coded backgrounds. Scores read from Phase 1. `InfoTip` on each score shows the formula with the week's inputs.
- [x] Old saved layouts load and gain the view — proof: `node --import tsx --test src/lib/layout.check.ts` — covers AC-5. Evidence (2026-12-10): passes; red-green: without `restoreMissing` the old-layout case fails.
- [x] Browser preview `?section=leaderboard` shows the 5 cards on mock data, with formula tooltips — proof: screenshots in `~/Downloads/tokai-leaderboard/` — covers AC-1 (preview), AC-4. Evidence: `01-preview-top.png`, `02-preview-weeks-achievements.png`, `03-preview-score-formula-tooltip.png`.

#### Phase 3: Real app, gates and docs
**Status:** DONE
**Files:** `AGENTS.md` (storage line and fairness rules), `README.md` if it lists the views.
- [x] Linux app shows this week's score from real Claude and Codex data, and a closed window keeps its score after a restart — proof: screenshots in `~/Downloads/tokai-leaderboard/` — covers AC-1 (app), AC-3. Evidence: see AC-1, AC-3, AC-6; AGENTS.md and README in `da14bab`.
- [x] Full gate passes — proof: `npm run check` — covers AC-6. Evidence: see AC-1, AC-3, AC-6; AGENTS.md and README in `da14bab`.
- [x] AGENTS.md states the storage exception and F1–F8 — proof: PR diff. Evidence: see AC-1, AC-3, AC-6; AGENTS.md and README in `da14bab`.
