# PRD-005 — Global leaderboard, share card and public board

**Status:** DESIGN — approved for design by the maintainer (rsaz, 2026-12-12), not built. Decisions marked **Open** need the maintainer before their phase starts.
**Depends on:** PRD-004 (Analytics → Leaderboard, the local score) merged.
**Backend host:** GroundZero (gzero), the maintainer's platform.
**For the implementing agent:** read this file top to bottom, then PRD-004 (`../done/PRD-004-leaderboard.md`) and `AGENTS.md`. Build one phase per PR, in order. Every rule in "Principles" is a hard requirement; a phase is done only when its acceptance criteria pass.

## Contents

1. [Why](#why)
2. [Principles (hard rules)](#principles-hard-rules)
3. [Phases](#phases)
4. [How it looks](#how-it-looks)
5. [Game rules: score, leagues, groups](#game-rules-score-leagues-groups)
6. [What is sent, and nothing else](#what-is-sent-and-nothing-else)
7. [Identity: GitHub device sign-in](#identity-github-device-sign-in)
8. [Server API](#server-api)
9. [Database](#database)
10. [Weekly settlement](#weekly-settlement)
11. [Server code and the shared formula](#server-code-and-the-shared-formula)
12. [Deploying on gzero](#deploying-on-gzero)
13. [App changes (Rust and SolidJS)](#app-changes-rust-and-solidjs)
14. [Cheating and abuse](#cheating-and-abuse)
15. [Privacy and data rights](#privacy-and-data-rights)
16. [Acceptance criteria](#acceptance-criteria)
17. [Open decisions](#open-decisions)

## Why

PRD-004 gives each user a score for their own weeks. Nobody else sees it, so it brings existing users back but cannot bring new ones. People download a tool when they see it in someone else's post. This PRD adds three things that can be seen from outside, in increasing cost:

| Phase | What | Backend | Why it matters |
|---|---|---|---|
| A | **Share card**: a 1200×630 image of your week, saved on your computer | none | Every post carries Tokai's name and URL. The cheapest growth loop. |
| B | **Global leaderboard**: opt-in weekly groups of 30 per league, promotion and demotion | gzero API + Postgres | A reason to open Tokai every week and to come back on Monday. |
| C | **Public board and README badge**: legends on the site, an SVG badge per player | same API | Links back to Tokai from GitHub profiles and the site. |
| D | **Squads** (friends or a team with an invite code) | same API | Later, own PRD. Listed so B's schema leaves room. |

Non-goals: prizes or anything with money; ranking by token volume or spend; anything in the quick panel or the tray; company-wide dashboards; a web sign-in other than GitHub; any change to how Tokai reads providers.

## Principles (hard rules)

1. **Off by default, one switch.** Nothing leaves the machine until the user turns on Settings → Global leaderboard and signs in. Turning it off deletes their server data. Tokai stays fully usable offline and without an account.
2. **A fixed payload.** Only the fields in [What is sent](#what-is-sent-and-nothing-else). Never token counts, prompts, project or file names, models, session ids, paths, plan names, account emails or machine ids. A test fixes the payload's exact key set.
3. **The server computes the score.** The client sends inputs; the server scores them with the same formula as the app ([shared formula](#server-code-and-the-shared-formula)). A score sent by a client is never stored.
4. **Measured weeks only count.** A week with any estimated window (backfilled, or topped up because Tokai was not running near a reset) is shown but can never promote or win a place.
5. **Read-only sign-ins stay read-only.** The leaderboard never reads Claude, Codex, Cursor, OpenCode or Antigravity credentials. Its only secret is its own key, stored like the Console Admin key (`paths::write_private`, owner-only, never logged, never echoed).
6. **Network only off the main thread**, with a timeout on every request (AGENTS.md). The MCP server and `tokai --json` never touch the network for this.
7. **No IP addresses or user agents are stored.** Rate limits keep them in memory only.
8. **Same fairness rules as PRD-004 (F1–F8).** Plan size, token volume, weekday rhythm and tool mix do not change the score; a missing part is left out; every number shows its formula.

## Phases

### Phase A — Share card (no backend)

- Analytics → Leaderboard gets a **Share** button on the "Your standing" card and on each ranked row of "Your weeks".
- It draws a 1200×630 PNG on a `<canvas>` (mockup: [share-card.png](mockups/share-card.png)): week label, score, league art and name, Pace and Efficiency, streak, up to two earned badges, the tools used that week, the Tokai logo, "free usage monitor for AI coding tools" and `rsaz.github.io/tokai`. With Phase B joined, it also shows the global rank ("#4 of 30").
- "Save image" writes `tokai-week-<ISO week>.png` to the Downloads folder through a Rust command and shows the path, with a "Show in folder" link. A second button copies the image to the clipboard where the webview allows it (`navigator.clipboard.write` with an `image/png` `ClipboardItem`); hide that button where it fails (WebKitGTK may refuse).
- Nothing is uploaded. No account.
- Size: S.

### Phase B — Global leaderboard

- Server on gzero ([API](#server-api), [database](#database), [settlement](#weekly-settlement)).
- Settings → Global leaderboard: join, sign in with GitHub, display choice, auto-publish, leave ([join-flow.png](mockups/join-flow.png)).
- Analytics → Leaderboard gets a two-way switch, **Your weeks | Global** ([global-tab.png](mockups/global-tab.png)). Global shows your global league, last week's result, the share card and your group of 30.
- Size: L to XL (server, Rust client, UI, tests, deploy).

### Phase C — Public board and badge

- `site/leaderboard.html` (built by `scripts/build-site.mjs`): players per league, this week's top 10 Token Legends who chose "show me on the public page" (off by default), and a Download button.
- `GET /v1/badge/<login>.svg`: a shields-style badge ("tokai · Gold · 6-week streak") for players with a public profile, linking to the site. The Settings section shows the Markdown to paste.
- Size: M.

### Phase D — Squads (later)

Not designed here. The schema keeps groups generic (`groups.kind`) so a squad can be a group whose members come from an invite code.

## How it looks

| Screen | Mockup | Source |
|---|---|---|
| Analytics → Leaderboard → Global | [mockups/global-tab.png](mockups/global-tab.png) | [global-tab.html](mockups/global-tab.html) |
| Settings → Global leaderboard (four states) | [mockups/join-flow.png](mockups/join-flow.png) | [join-flow.html](mockups/join-flow.html) |
| Share card, 1200×630 | [mockups/share-card.png](mockups/share-card.png) | [share-card.html](mockups/share-card.html) |

The HTML mockups use `mock.css`, an approximation of the dark theme; they are pictures, not app code. Build the real screens with the app's theme tokens (`src/lib/theme.ts`), the existing card board (`Board`, `CARD_VIEWS`) and the PRD-004 components (`LeagueBadge`, `Explained`, `Card`). Render a mockup again with:

```sh
cd docs/PRDs/PRD-005-global-leaderboard/mockups
google-chrome-stable --headless=new --window-size=1120,1010 --hide-scrollbars \
  --allow-file-access-from-files --screenshot="$PWD/global-tab.png" "file://$PWD/global-tab.html"
```

![Global tab](mockups/global-tab.png)

![Join flow](mockups/join-flow.png)

![Share card](mockups/share-card.png)

UI rules:

- The Global switch only shows once the user has joined; before that, the Leaderboard header shows one line: "Compare with other players: Settings → Global leaderboard".
- Projected scores carry a "projected" pill, estimated finals an "estimated" pill. The user's own row is highlighted like PRD-004's current week.
- Promotion and demotion lines sit between rows, green and red, with words ("places 1–5 move up to Platinum"), never color alone.
- Avatars come from GitHub (`avatars.githubusercontent.com`) and are drawn at 20 px; aliases get a colored circle from a hash of the alias. The app's CSP must allow that image host (check `tauri.conf.json`).

## Game rules: score, leagues, groups

### Score

The week score is PRD-004's `S = 0.6 × P + 0.4 × C`, with Pace full at `FULL_USE = 90`% and missing parts handed over (F4). The server computes it from the inputs ([formula](#server-code-and-the-shared-formula)). A week is **final** once the user's local week has closed and the app has no tools still loading; until then it is **projected**.

### Global leagues

The same six names and art as PRD-004: Bronze, Silver, Gold, Platinum, Obsidian, Token Legend. The global league is a different number from the personal one, so the UI always says "global league" on the Global side.

- A new player starts in **Bronze** (Open decision O2).
- Each group week, in each group: places 1–5 move up one league, places 26–30 move down one (never below Bronze or above Token Legend). In a group smaller than 30, the zones shrink: `up = down = floor(size / 6)`, and no one moves in a group of fewer than 10.
- Only a **final, measured** week can take a promotion place. A player with no final measured week that group week holds their league (no promotion, no demotion), and is listed at the bottom as "no final week".
- Ties: higher S, then higher P, then the earlier final publish.
- In Token Legend, places 1–3 get a crown mark for that week instead of a promotion.

### Groups

- A **group week** runs Tuesday 12:00 UTC to the next Tuesday 12:00 UTC and is named after the ISO week of the Monday it contains (for example 2026-W50). That covers the scoring week (each user's local Monday to Monday) plus 36 hours for every time zone's week to close and publish its final.
- At each settlement the server forms the next group week's groups: every player who published anything in the last 14 days, by league, shuffled with a seed made of the group week and league (`sha256`, so a rerun forms the same groups), cut into groups of up to 30 (sizes as even as possible, none under 10 unless the league has fewer players).
- A player who joins mid-week goes into an open group of their league (fewest members first), or a new one.
- A player absent for 14 days leaves group formation but keeps their league; publishing again brings them back next settlement.

### Streak and badges

The global streak counts consecutive group weeks with a final measured S ≥ 70; a week with no final pauses it (as PRD-004 F5). Badges stay personal (PRD-004); the global board shows at most the streak.

## What is sent, and nothing else

One request per publish: `PUT /v1/weeks/{isoWeek}`. The app publishes the current week's projected inputs at most every 6 hours while Tokai runs, and the final inputs once, after the local week closes and no provider is `pending`.

```json
{
  "final": true,
  "windows": [
    { "tool": "claude", "pct": 88, "lockedHours": 0, "windowHours": 168, "share": 0.71, "measured": true },
    { "tool": "codex", "pct": 64, "lockedHours": 0, "windowHours": 168, "share": 0.29, "measured": true }
  ],
  "leakShare": 0.09,
  "activeDays": 5,
  "app": "1.12.0"
}
```

| Field | From PRD-004 (`WeekInputs`) | Why it is enough |
|---|---|---|
| `windows[].tool` | `WindowInput.source` (`claude`, `codex`, `cursor`, `opencode`, `agy`) | Shows the tools column; no plan or account |
| `windows[].pct`, `lockedHours`, `windowHours` | same names | Pace per window |
| `windows[].share` | `weight / Σ weight` of the week's windows, rounded to 0.01 | Tool mix (F6) without token counts |
| `windows[].measured` | `!estimated && !projected` | Rule 4 |
| `leakShare` | `min(leakWeight, cleanWeight) / cleanWeight`, or `null` with no Claude or Codex tokens | Efficiency without token counts |
| `activeDays` | same | F5 rest weeks |
| `app` | the app version | Formula changes and bug triage |

The client builds this in one function (`src/lib/globalBoard.ts`, `publishPayload(week: WeekInputs)`) and Settings shows its exact output for the current week before the user joins.

## Identity: GitHub device sign-in

GitHub's OAuth **device flow** fits a desktop app: no redirect URL, no browser window owned by Tokai, and no client secret in the app.

1. Maintainer setup (once): create an OAuth App "Tokai Leaderboard" under the `rsaz` account, enable Device Flow, note its client id (public; compiled into the app) and client secret (server env only).
2. App: `POST https://github.com/login/device/code` with `client_id` and an empty `scope` (public profile only). Show `user_code`, open `verification_uri` with `update::open_page` (`https://github.com/` is already allowed).
3. App: poll `POST https://github.com/login/oauth/access_token` every `interval` seconds; handle `authorization_pending`, `slow_down` (add 5 s), `expired_token`, `access_denied`.
4. App: `POST /v1/session` with the GitHub token. The server checks it belongs to the Tokai OAuth App (`POST https://api.github.com/applications/{client_id}/token`, basic auth with the client id and secret), reads `GET https://api.github.com/user`, refuses accounts created under 30 days ago (`account_too_new`), upserts the player and returns its own session key (32 random bytes, base64url; the server stores only its SHA-256).
5. App: forgets the GitHub token and saves the session key in `leaderboard-key` in Tokai's config folder via `paths::write_private`. That is the second secret Tokai stores; it is Tokai's own, sent only to the leaderboard API.

Display: the GitHub login and avatar, or an alias the server makes once per player ("Amber Otter #2817", adjective + animal + 4 digits), switchable at any time.

## Server API

Base URL: `https://tokai-leaderboard.gzer0.dev` (Open decision O1 for a custom domain). JSON in and out, `Authorization: Bearer <session key>` where marked 🔒. Every error is `{ "error": "<code>", "message": "<plain sentence>" }`. CORS allows only `https://rsaz.github.io` for public routes; the app does not need CORS (requests come from Rust).

| Method and path | Auth | Body → answer | Notes |
|---|---|---|---|
| `GET /healthz` | – | → `{ ok: true }` | gzero health check |
| `POST /v1/session` | – | `{ githubToken }` → `201 { key, player }` | Steps in [Identity](#identity-github-device-sign-in). `403 account_too_new`, `401 bad_token` |
| `DELETE /v1/session` | 🔒 | → `204` | Signs this key out |
| `GET /v1/me` | 🔒 | → `{ player }` | `player = { id, display, name, avatar, league, streak, publicProfile, groupId }` |
| `PATCH /v1/me` | 🔒 | `{ display?: "github" \| "alias", publicProfile?: boolean }` → `{ player }` | |
| `DELETE /v1/me` | 🔒 | → `204` | Deletes the player, their weeks, memberships, sessions and reports about them, in one transaction |
| `GET /v1/me/export` | 🔒 | → everything stored about the player | GDPR export |
| `PUT /v1/weeks/{isoWeek}` | 🔒 | payload above → `{ score, pace, clean, final, measured }` | Validation below. `409 week_settled` after its group week settled; `429` for a projected update within the hour |
| `GET /v1/group` | 🔒 | → `{ groupWeek, league, settlesAt, zones: { up, down }, members: [...] }` | `members[] = { rank, name, avatar, score, pace, clean, streak, tools, state: "final" \| "projected" \| "none", estimated, me }` |
| `GET /v1/results/{groupWeek}` | 🔒 | → `{ league, rank, size, move: "up" \| "down" \| "stay", newLeague }` | The "Last week" card |
| `POST /v1/reports` | 🔒 | `{ playerId, reason }` → `202` | One open report per reporter and player |
| `GET /v1/public/summary` | – | → `{ players, byLeague, legends: [...] }` | Phase C. Legends: top 10 Token Legends with `publicProfile` |
| `GET /v1/badge/{login}.svg` | – | → SVG | Phase C. 404 unless `publicProfile` |
| `POST /v1/admin/players/{id}/hide` | admin key | → `204` | `ADMIN_KEY` env; hidden players leave groups and public pages |

**Validation of `PUT /v1/weeks/{isoWeek}`** (refuse with `400 invalid_week` and the field):

- `isoWeek` is the current or the previous ISO week (UTC, ± 14 hours for time zones); `final: true` only once the week's Monday + 7 days − 14 hours has passed.
- 1–8 windows; `tool` from the enum; `0 ≤ pct ≤ 100`; `1 < windowHours ≤ 744`; `0 ≤ lockedHours ≤ windowHours`; `0 ≤ share ≤ 1` and the shares sum to 1 ± 0.02; at most one window per tool and `windowHours`.
- `leakShare` is `null` or `0 ≤ leakShare ≤ 1`; `activeDays` is an integer 0–7; `app` matches `^\d+\.\d+\.\d+`.
- A final week cannot go back to projected. A final may be replaced until settlement (the latest wins).

## Database

Postgres (gzero managed). Migrations in `server/leaderboard/migrations/*.sql`, run by gzero's release command before each deploy.

```sql
CREATE TABLE players (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  github_id     bigint UNIQUE NOT NULL,
  login         text NOT NULL,
  avatar_url    text NOT NULL,
  alias         text NOT NULL,
  display       text NOT NULL DEFAULT 'github' CHECK (display IN ('github','alias')),
  public_profile boolean NOT NULL DEFAULT false,
  league        smallint NOT NULL DEFAULT 0 CHECK (league BETWEEN 0 AND 5),  -- 0 Bronze … 5 Token Legend
  hidden        boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_publish  timestamptz
);

CREATE TABLE sessions (
  key_hash      bytea PRIMARY KEY,                -- sha256 of the key
  player_id     uuid NOT NULL REFERENCES players ON DELETE CASCADE,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_used_at  timestamptz NOT NULL DEFAULT now() -- keys unused for 180 days are deleted
);

CREATE TABLE weeks (
  player_id     uuid NOT NULL REFERENCES players ON DELETE CASCADE,
  iso_week      text NOT NULL,                    -- '2026-W50'
  final         boolean NOT NULL,
  measured      boolean NOT NULL,                 -- every window measured
  inputs        jsonb NOT NULL,                   -- the validated payload, nothing else
  score         smallint, pace smallint, clean smallint,  -- computed by the server
  app_version   text NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (player_id, iso_week)
);

CREATE TABLE groups (
  id            bigserial PRIMARY KEY,
  group_week    text NOT NULL,                    -- '2026-W50'
  kind          text NOT NULL DEFAULT 'league',   -- 'squad' later (Phase D)
  league        smallint,
  settled_at    timestamptz
);
CREATE INDEX ON groups (group_week, league);

CREATE TABLE group_members (
  group_id      bigint NOT NULL REFERENCES groups ON DELETE CASCADE,
  player_id     uuid NOT NULL REFERENCES players ON DELETE CASCADE,
  final_rank    smallint,                         -- set at settlement
  move          smallint,                         -- -1, 0, +1, set at settlement
  PRIMARY KEY (group_id, player_id)
);

CREATE TABLE reports (
  id            bigserial PRIMARY KEY,
  reporter_id   uuid NOT NULL REFERENCES players ON DELETE CASCADE,
  player_id     uuid NOT NULL REFERENCES players ON DELETE CASCADE,
  reason        text NOT NULL CHECK (length(reason) <= 500),
  created_at    timestamptz NOT NULL DEFAULT now(),
  resolved      boolean NOT NULL DEFAULT false,
  UNIQUE (reporter_id, player_id, resolved)
);
```

Retention: `weeks` rows older than 104 weeks are deleted by the settlement task. At about 1 KB a row, the free 1 GB Starter database holds about a million player-weeks.

## Weekly settlement

A gzero **task service** `settle` with cron `0 12 * * 2` (Tuesday 12:00 UTC), time limit 5 minutes, 2 retries. It runs `node dist/settle.js`, which is idempotent (a group with `settled_at` set is skipped):

1. For each unsettled group of the group week that just ended: rank members by the [rules](#global-leagues), write `final_rank` and `move`, update `players.league`, set `settled_at`. One transaction per group.
2. Form the next group week's groups ([Groups](#groups)).
3. Delete sessions unused for 180 days and weeks older than 104 weeks.
4. Log counts only (groups settled, players moved, groups formed), never names.

The API refuses `final` publishes for a settled group week (`409 week_settled`), so a late final never changes a result.

## Server code and the shared formula

```text
server/leaderboard/
  package.json          # Node 22, "type": "module"; deps: hono, @hono/node-server, postgres, zod
  tsconfig.json
  src/
    main.ts             # Hono app, routes, CORS, rate limits (in memory), /healthz
    routes/             # session.ts, me.ts, weeks.ts, group.ts, public.ts, admin.ts
    github.ts           # token check against the OAuth App, GET /user
    validate.ts         # zod schema of the payload (the table above)
    score.ts            # imports shared/scoreFormula.ts; payload → { score, pace, clean }
    groups.ts           # ranking, zones, moves, seeded group formation (pure functions)
    settle.ts           # the task's entry point
    db.ts               # postgres client from DATABASE_URL
    shared/scoreFormula.ts  # a verbatim copy of src/lib/scoreFormula.ts (checked, see below)
  migrations/0001_init.sql
  test/                 # node --test: validate, score, groups, settle against a disposable Postgres
```

**One formula (F8 across app and server).** Phase B first moves the pure scoring math (`windowPace`, the weighted week pace, `cleanOf`, the S blend, `FULL_USE`, `PACE_SHARE`) out of `src/lib/leaderboardScore.ts` into `src/lib/scoreFormula.ts`, which imports nothing. The app imports it from there; the server keeps a byte-for-byte copy in `server/leaderboard/src/shared/scoreFormula.ts`, and `scripts/check-arch.mjs` fails when the two differ. A copy plus a check works whatever folder gzero builds from. The server scores `share` where the app scores `weight`; the two give the same pace because the pace is a weighted average.

**CI.** Add the server's `npm test` to `ci.yml` and teach `scripts/ci-plan.mjs` that `server/**` changes need the server job (and nothing else). The release workflow does not build the server.

## Deploying on gzero

One gzero **product**, `tokai-leaderboard`, made of:

| Part | gzero kind | Settings | Monthly cost |
|---|---|---|---|
| API | `api`, Node, Small (512 MB) | repo `rsaz/tokai`, folder `server/leaderboard`, branch `main`; build `npm ci && npm run build`; start `node dist/main.js`; release `node dist/migrate.js`; health check `/healthz`; non-root, read-only root filesystem | $9 |
| Database | managed Postgres, Starter (1 GB) | gives `DATABASE_URL` and `DIRECT_URL` to the API and the task | $0 |
| Settlement | `task`, cron `0 12 * * 2` | same folder; command `node dist/settle.js`; time limit 5 min; 2 retries | per second, within included minutes |

Environment (gzero env vars, encrypted, never in the repo): `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `ADMIN_KEY`, `PUBLIC_ORIGIN=https://rsaz.github.io`. Turn on zero-downtime deploys and automatic rollback for the API.

Steps for the agent (each paid step needs the maintainer's yes; gzero's CLI and MCP answer with the price first):

1. `gzero scan` in `server/leaderboard` to confirm it is detected as a Hono API.
2. Create the product with the API and the Starter database; set the env vars; deploy; check `/healthz`.
3. Add the task service with its cron; run it once by hand on an empty database (it must succeed with nothing to do).
4. Put the base URL in the app (`LEADERBOARD_API` in `src-tauri/src/leaderboard/api.rs`), overridable with the `TOKAI_LEADERBOARD_API` environment variable for local runs.

Local development: `docker run -e POSTGRES_PASSWORD=dev -p 5432:5432 postgres:16`, then `DATABASE_URL=postgres://postgres:dev@localhost/postgres npm run dev` in `server/leaderboard`, and `TOKAI_LEADERBOARD_API=http://localhost:8787 npm run tauri dev`.

## App changes (Rust and SolidJS)

### Rust: `src-tauri/src/leaderboard/`

| File | What |
|---|---|
| `mod.rs` | Tauri commands, all `async` (off the main thread): `leaderboard_status`, `leaderboard_sign_in_start`, `leaderboard_sign_in_wait`, `leaderboard_publish`, `leaderboard_group`, `leaderboard_results`, `leaderboard_update_me`, `leaderboard_leave`, `save_share_card` |
| `github.rs` | Device flow (steps 2–3 of Identity) with `ureq`, 10 s timeouts |
| `api.rs` | Calls to the API with the session key, 10 s timeouts; maps errors to plain sentences |
| `key.rs` | Read, write (`paths::write_private`) and delete `leaderboard-key`; never logged; `status` reports only whether it exists |

`leaderboard_leave` calls `DELETE /v1/me`, then deletes the key even if the server cannot be reached (and says so). `save_share_card(png: Vec<u8>, name: String)` writes to the Downloads folder (add `paths::downloads()` for Linux, macOS and Windows) after checking the name matches `^tokai-week-\d{4}-W\d{2}\.png$`.

### SolidJS

| File | What |
|---|---|
| `src/lib/scoreFormula.ts` | The pure formula, moved out of `leaderboardScore.ts` (see above) |
| `src/lib/globalBoard.ts` | `publishPayload(week)`; the publish schedule (projected at most every 6 h, final once); last publish per week in `localStorage` `tokai.leaderboard.global.v1` |
| `src/lib/shareCard.ts` | Draws the 1200×630 card on a canvas (Phase A) |
| `src/features/analytics/GlobalBoard.tsx` | Cards: global league, last week, share, group table |
| `src/features/settings/GlobalBoardSettings.tsx` | The four states of the Settings section |
| `src/lib/layout.ts` | A `global` card view reached from the Leaderboard header switch, not the sidebar |
| `src/mocks/` | A sample group, results and a signed-in status, so the browser preview shows Global without a server |

The preview (`npm run dev`) must render every Global and Settings state from mocks; `?section=global` opens the Global view.

### Docs to update in the same PRs

- `AGENTS.md`: a "Global leaderboard" rule block with principles 1–7; the second own secret next to the Console Admin key paragraph; the `server/leaderboard` folder in the layout.
- `README.md`: Leaderboard section (share card, global board, what is sent).
- `site/`: a privacy page for the leaderboard (Phase B) and the public board (Phase C).
- `docs/platforms.md`: where `leaderboard-key` lives on each OS.

## Cheating and abuse

Scores come from each player's own machine and Tokai is open source, so a determined player can send made-up inputs. The design keeps cheating unrewarding and visible rather than impossible:

- No prizes, ever. A week's reward is a place in a group of 30.
- The server scores inputs itself and validates every field; inputs at the edge (every window at exactly `FULL_USE`, `leakShare` 0, 7 active days, week after week) are flagged for review, not refused.
- Only final, measured weeks promote. A final is one per player and week and frozen at settlement.
- One player per GitHub account, accounts at least 30 days old.
- Rate limits: 60 requests per minute per key, 10 session creations per hour per IP (in memory).
- Reports from players; `hide` by the maintainer; hidden players leave groups at the next settlement.
- The burn-for-score incentive is removed at the formula: Pace earns nothing past `FULL_USE`, and leaks lower Efficiency.

## Privacy and data rights

- What is stored: GitHub id, login and avatar URL, the alias, the display choice, league, the validated weekly inputs and the server's scores, group memberships, reports. Nothing else.
- Where: gzero's managed Postgres (Hetzner, EU), with gzero's backups.
- Rights: export (`GET /v1/me/export`, a Settings button), delete (`DELETE /v1/me`, the Leave button), change display at any time.
- Retention: weeks 104 weeks; unused keys 180 days; a deleted player is gone at once (backups age out on gzero's schedule; the privacy page says so).
- Legal basis: consent (the join step shows the exact payload). The privacy page on the site goes live before Phase B ships.

## Acceptance criteria

### Phase A — Share card

- [ ] A-1: Share on "Your standing" and on a ranked row saves `tokai-week-<ISO week>.png` (1200×630) to Downloads and shows its path; works in the Linux app and in the browser preview (where it downloads the file).
- [ ] A-2: The card shows the week's figures exactly as the Leaderboard does (same score, league, streak); an estimated week says "estimated".
- [ ] A-3: No network request is made (checked in the preview's network log).
- [ ] A-4: `npm run check` passes.

### Phase B — Global leaderboard

- [ ] B-1: With the setting off, the app makes no request to the leaderboard API or GitHub (a test drives the publish scheduler with the setting off and asserts no call).
- [ ] B-2: `publishPayload` returns exactly the documented keys for a fixture week; a test fails if a key is added.
- [ ] B-3: The device flow handles `authorization_pending`, `slow_down`, `expired_token` and `access_denied` (Rust tests with a stubbed HTTP layer).
- [ ] B-4: `leaderboard-key` is written owner-only, never logged (grep test in `check-arch.mjs` like the Console key), and removed by Leave.
- [ ] B-5: Server: validation refuses each bad field; the server's score equals `scoreFormula.ts` on 20 fixture weeks; the copy check fails on a changed byte.
- [ ] B-6: Server: settlement ranks, moves and forms groups by the rules (pure tests in `groups.ts`), is idempotent (run twice, same result), and a late final gets `409`.
- [ ] B-7: `DELETE /v1/me` removes every row of the player (test against Postgres).
- [ ] B-8: Deployed on gzero: `/healthz` answers, the task ran once by hand, a test account joined from the Linux app, published a projected and a final week, saw its group and left (its rows gone).
- [ ] B-9: Global view and the four Settings states render in the preview from mocks; screenshots added to the PR.
- [ ] B-10: AGENTS.md, README, the privacy page and `docs/platforms.md` updated.

### Phase C — Public board and badge

- [ ] C-1: `site/leaderboard.html` shows counts per league and opted-in legends, built by `scripts/build-site.mjs`, with a Download button.
- [ ] C-2: `GET /v1/badge/<login>.svg` renders for public profiles and is `404` otherwise; Settings shows the Markdown to copy.
- [ ] C-3: Nobody appears on a public page without `publicProfile` on.

## Open decisions

| # | Question | Proposed default |
|---|---|---|
| O1 | Domain for the API: `tokai-leaderboard.gzer0.dev`, or a custom domain? | Start on `gzer0.dev`; a custom domain later costs nothing on gzero |
| O2 | Starting global league: Bronze for everyone, or placed by the personal league of the last 4 measured weeks (capped at Gold)? | Bronze (simple, can't be gamed by history) |
| O3 | Group size 30, zones 5 up and 5 down? | Yes |
| O4 | Show the tools column (Claude, Codex, …) in groups? | Yes; it is part of the join consent |
| O5 | Public page and badge: opt-in per player (default off)? | Yes |
| O6 | GitHub account age minimum | 30 days |
| O7 | OAuth App owner: the `rsaz` user or an organization? | `rsaz` user, as the repo |
