/**
 * Self-check for the Leaderboard (PRD-004): fairness rules F1–F8, the meter recorder and the store.
 * Run: `node --import tsx --test src/lib/leaderboard.check.ts`.
 */
import {
  leakShare,
  readLeaderboard,
  readStore,
  recordReadings,
  type WeekInputs,
  weekEnd,
  weekStart,
} from "./leaderboard.ts";
import { FULL_USE, scoreBoard } from "./leaderboardScore.ts";
import type { HourBucket, LeakSession, ProviderUsage, UsageHistory } from "./types.ts";

const failures: string[] = [];
const assert = (ok: unknown, msg: string) => void (ok || failures.push(msg));
const KEY = "tokai.leaderboard.v1";
const HOUR = 3600;
const DAY = 24 * HOUR;

/** Week `k` after a fixed Monday, local time. */
const W0 = weekStart(1_800_000_000);
const wk = (k: number) => Array.from({ length: k }).reduce<number>((t) => weekEnd(t), W0);

function memory() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
  };
}

function bucket(source: HourBucket["source"], hour: number, tokens: number): HourBucket {
  return { source, model: "m", hour, input: tokens, output: 0, cacheRead: 0, cacheWrite: 0, requests: 1, cents: 0 };
}

const leak = (lastAt: number, weight: number, firstAt = lastAt) =>
  ({ source: "claude", firstAt, lastAt, weight }) as LeakSession;
const history = (buckets: HourBucket[], readAt: number, leaks: LeakSession[] = []): UsageHistory => ({
  buckets,
  sources: [],
  readAt,
  leaks,
});

function provider(used: number, start: number, end: number, fetchedAt: number, source = "claude"): ProviderUsage {
  return {
    id: source,
    name: source,
    symbol: "",
    plan: "",
    source: source as ProviderUsage["source"],
    confidence: "high",
    status: "connected",
    fetchedAt,
    limits: [{ label: "Weekly limit", usedPercent: used, resetsIn: "", resetsAt: end, windowSecs: end - start }],
  };
}

/** Two requests a day on `days` days of the window ending at `end`, `tokens` each. */
function work(end: number, days: number, tokens: number, source: HourBucket["source"] = "claude"): HourBucket[] {
  const out: HourBucket[] = [];
  for (let d = 0; d < days; d++)
    for (const h of [10, 14]) out.push(bucket(source, end - 7 * DAY + d * DAY + h * HOUR, tokens));
  return out;
}

// One window: Thursday noon of week 1, with a reading 10 minutes before the reset.
const END = wk(1) + 3 * DAY + 12 * HOUR;
const START = END - 7 * DAY;
const LATER = wk(2) + DAY;
const reading = (pct: number, at = END - 600, fullAt: number | null = null) => ({
  source: "claude",
  label: "Weekly limit",
  start: START,
  end: END,
  pct,
  at,
  fullAt,
});

function weekOne(buckets: HourBucket[], pct: number | null, leaks: LeakSession[] = [], fullAt: number | null = null) {
  const kv = memory();
  if (pct !== null)
    kv.setItem(KEY, JSON.stringify({ readings: [reading(pct, END - 600, fullAt)], weeks: [], xpBanked: 0 }));
  return readLeaderboard(history(buckets, LATER, leaks), { providers: [] }, LATER, kv).weeks.find(
    (w) => w.inputs.start === wk(1),
  );
}

// F1 plan size and F2 volume: twice the limit used the same way (2× tokens, same %) scores the same.
{
  const a = weekOne(work(END, 7, 1000), 80, [leak(wk(1) + DAY, 3000)]);
  const b = weekOne(work(END, 7, 2000), 80, [leak(wk(1) + DAY, 6000)]);
  // 80% of a FULL_USE (90%) target: P = 89.
  assert(a?.pace === 89 && a.clean !== null && a.clean < 100, `plan A: P ${a?.pace} C ${a?.clean}`);
  assert(a?.score === b?.score && a?.clean === b?.clean, `F1: 2× limit gave S ${a?.score} vs ${b?.score}`);
  assert(a?.score === Math.round(0.6 * 89 + 0.4 * (a?.clean ?? 0)), `S is not 0.6 P + 0.4 C: ${a?.score}`);
}

// F2 through the backfill: 3× every token count with the same meter gives the same estimated week.
{
  const backfilled = (scale: number) => {
    const now = END + 3 * DAY; // the current window started at END
    const buckets = [...work(END, 7, 1000 * scale), ...work(END + 7 * DAY, 3, 2000 * scale)];
    const board = readLeaderboard(
      history(buckets, now),
      { providers: [provider(30, END, END + 7 * DAY, now)] },
      now,
      memory(),
    );
    return board.weeks.find((w) => w.inputs.start === wk(1));
  };
  const one = backfilled(1);
  const three = backfilled(3);
  assert(one?.inputs.windows[0]?.estimated, "a backfilled window is not marked estimated");
  // 30% from 12k tokens: the 14k-token week before ends at 35%, so P = 35 ÷ 90 = 39.
  assert(one?.pace === 39, `backfill used the wrong ratio: P ${one?.pace}`);
  assert(one?.score === three?.score, `F2: 3× tokens gave S ${one?.score} vs ${three?.score}`);
}

// F3 rhythm: five-day and seven-day weeks with the same final % and no lockout get the same P.
{
  const five = weekOne(work(END, 5, 1400), 90);
  const seven = weekOne(work(END, 7, 1000), 90);
  assert(five?.pace === 100 && seven?.pace === 100, `F3: P ${five?.pace} vs ${seven?.pace}`);
  // 100% two days before a 7-day reset: 100 × (1 − 48/168) = 71.
  const early = weekOne(work(END, 5, 1000), 100, [], END - 2 * DAY);
  assert(early?.pace === 71, `100% two days early should give P 71, gave ${early?.pace}`);
}

// Recorder top-up: Tokai stopped two days before the reset; the tokens after the last reading count.
{
  const buckets = [...work(END, 5, 1000), bucket("claude", END - DAY, 600)];
  const late = weekOne(buckets, 50, [], null);
  const kv = memory();
  kv.setItem(KEY, JSON.stringify({ readings: [reading(50, END - 2 * DAY - 1)], weeks: [], xpBanked: 0 }));
  const board = readLeaderboard(history(buckets, LATER), { providers: [] }, LATER, kv);
  const w = board.weeks.find((x) => x.inputs.start === wk(1))?.inputs.windows[0];
  // 50% from the 10k tokens before it, so 600 more tokens add 3%.
  assert(Math.abs((w?.pct ?? 0) - 53) < 1e-9 && w?.estimated, `top-up gave ${w?.pct}% estimated ${w?.estimated}`);
  assert(late?.inputs.windows[0]?.estimated === false, "a reading 10 minutes before the reset is not final");
  // Enough tokens after the reading to run out: the slot that crosses 100% starts the lockout.
  const run = [...work(END, 5, 1000), bucket("claude", END - DAY, 20_000)];
  kv.setItem(KEY, JSON.stringify({ readings: [reading(50, END - 2 * DAY - 1)], weeks: [], xpBanked: 0 }));
  const out = readLeaderboard(history(run, LATER), { providers: [] }, LATER, kv).weeks.find(
    (x) => x.inputs.start === wk(1),
  );
  const spent = out?.inputs.windows[0];
  assert(spent?.pct === 100 && Math.abs(spent.lockedHours - 23.75) < 0.01, `run-out: ${JSON.stringify(spent)}`);
}

// F4: a missing part hands its weight to the other.
{
  const noClean = weekOne(work(END, 7, 1000, "agy"), 70);
  assert(noClean?.clean === null && noClean.score === 78, `no Claude/Codex tokens: S ${noClean?.score}`);
  const noPace = weekOne(work(END, 7, 1000), null, [leak(wk(1) + DAY, 1000)]);
  assert(noPace?.pace === null && noPace.score === noPace.clean, `no weekly window: S ${noPace?.score}`);
}

// F5, F6 and the game layer on stored inputs.
{
  const week = (k: number, pct: number, days = 5, extra: Partial<WeekInputs> = {}): WeekInputs => ({
    start: wk(k),
    windows: [
      {
        source: "claude",
        label: "Weekly",
        end: wk(k) + DAY,
        pct,
        lockedHours: 0,
        windowHours: 168,
        weight: 1000,
        estimated: false,
        projected: false,
      },
    ],
    cleanWeight: 100,
    leakWeight: 0,
    leaks: 0,
    activeDays: days,
    tokens: 100,
    ...extra,
  });
  const board = scoreBoard([week(0, 80), week(1, 80, 1), week(2, 80)], 0, wk(9));
  assert(!board.weeks[1].ranked, "a one-day week ranked");
  assert(board.streak === 2, `F5: a rest week broke the streak: ${board.streak}`);
  // F6: a barely used second plan barely moves P.
  const side = {
    source: "codex" as const,
    label: "Weekly",
    end: wk(0) + DAY,
    pct: 0,
    lockedHours: 0,
    windowHours: 168,
    weight: 10,
    estimated: false,
    projected: false,
  };
  const mixed = scoreBoard([week(0, 100, 5, { windows: [week(0, 100).windows[0], side] })], 0, wk(9));
  assert(mixed.weeks[0].pace === 99, `F6: side plan moved P to ${mixed.weeks[0].pace}`);
  // Leagues, XP, badges.
  // Paces 96, 97, 98, 100: scores 98, 98, 99, 100.
  const run = [86, 87, 88, 90].map((pct, k) => week(k, pct));
  const game = scoreBoard(run, 0, wk(9));
  assert(game.league?.name === "Token Legend" && game.league.next === null, `league ${JSON.stringify(game.league)}`);
  const obsidian = scoreBoard([week(0, 72, 5, { cleanWeight: 0 }), week(1, 100, 5, { cleanWeight: 0 })], 0, wk(9));
  assert(
    obsidian.league?.name === "Obsidian" && obsidian.league.next?.gap === 5,
    `Obsidian: ${JSON.stringify(obsidian.league)}`,
  );
  assert(game.xp === 10 * (98 + 98 + 99 + 100), `XP ${game.xp}`);
  assert(
    game.earned.fire === 1 && game.earned.pacemaker === 1 && game.earned.best === 2,
    `badges ${JSON.stringify(game.earned)}`,
  );
  // Only the window that reached FULL_USE without a lockout snipes.
  assert(game.earned.sniper === 1 && game.earned.clean === 4, `sniper/clean ${JSON.stringify(game.earned)}`);
  const silver = scoreBoard([week(0, 30, 5, { cleanWeight: 0 }), week(1, 72, 5, { cleanWeight: 0 })], 0, wk(9));
  assert(silver.league?.name === "Silver" && silver.league.next?.gap === 8, `Silver: ${JSON.stringify(silver.league)}`);
  const current = scoreBoard([week(0, 90), week(1, 90)], 0, wk(1));
  assert(
    current.current?.score !== null && !current.weeks[1].ranked && current.xp === 1000,
    "the current week counted",
  );
  // FULL_USE: the last stretch of a limit earns nothing extra, so burning it never pays.
  const full = scoreBoard([week(0, FULL_USE), week(1, 100)], 0, wk(9));
  assert(full.weeks[0].pace === 100 && full.weeks[1].pace === 100, `FULL_USE: ${full.weeks.map((w) => w.pace)}`);
  // A badge is never earned on an estimate.
  const guessed = week(0, 95);
  guessed.windows[0].estimated = true;
  assert(scoreBoard([guessed], 0, wk(9)).earned.sniper === 0, "Quota Sniper from an estimated window");
}

// Recorder and store: last reading, first 100%, drift, failed reads, restart, freeze (AC-3, F8).
{
  const kv = memory();
  const read = (used: number, at: number, end = END) => recordReadings([provider(used, end - 7 * DAY, end, at)], kv);
  read(40, END - 3 * DAY);
  read(100, END - DAY);
  read(30, END - 2 * DAY); // an older figure a failed read kept: ignored
  read(100, END - 600, END + 5); // Codex's reset time drifts a few seconds
  const saved = readStore(kv).readings;
  assert(saved.length === 1 && saved[0].pct === 100, `readings ${JSON.stringify(saved)}`);
  assert(saved[0].fullAt === END - DAY && saved[0].at === END - 600, "the first 100% was not kept");
  // A restart reads the same store; closing the week freezes it and drops its readings,
  // but not while tools are still being checked (their limits drive the backfill).
  const buckets = work(END, 6, 1000);
  readLeaderboard(history(buckets, LATER), { providers: [], pending: ["claude"] }, LATER, kv);
  assert(!readStore(kv).weeks.length, "a week froze while tools were still being checked");
  const first = readLeaderboard(history(buckets, LATER), { providers: [] }, LATER, kv);
  const frozen = readStore(kv);
  assert(frozen.weeks.some((w) => w.start === wk(1)) && !frozen.readings.length, "week 1 was not frozen");
  assert(!JSON.stringify(frozen).match(/"(score|pace|clean|xp)"/), "F8: the store holds a score");
  // Months later the history no longer reaches week 1: the frozen inputs give the same score.
  const later = readLeaderboard(history([], wk(10)), { providers: [] }, wk(10), kv);
  const s1 = first.weeks.find((w) => w.inputs.start === wk(1));
  const s2 = later.weeks.find((w) => w.inputs.start === wk(1));
  assert(s1?.pace === 86 && s1.score === s2?.score, `frozen week rescored: ${s1?.score} vs ${s2?.score}`);
  // A year on, week 1 leaves the store but its XP stays.
  const xp = later.xp;
  const yearOn = readLeaderboard(null, { providers: [] }, wk(60), kv);
  assert(yearOn.xp === xp && !readStore(kv).weeks.some((w) => w.start === wk(1)), `XP went from ${xp} to ${yearOn.xp}`);
}

// A leak session that ran across two weeks counts in each by time, not all in its last week.
{
  const across = leak(wk(2) + DAY, 2000, wk(2) - DAY);
  assert(leakShare(across, wk(1), wk(2)) === 0.5 && leakShare(across, wk(2), wk(3)) === 0.5, "leak split");
  const buckets = [...work(wk(2), 7, 1000), ...work(wk(3), 7, 1000)];
  const board = readLeaderboard(history(buckets, wk(3) + DAY, [across]), { providers: [] }, wk(3) + DAY, memory());
  const w1 = board.weeks.find((w) => w.inputs.start === wk(1))?.inputs;
  const w2 = board.weeks.find((w) => w.inputs.start === wk(2))?.inputs;
  assert(w1?.leakWeight === 1000 && w2?.leakWeight === 1000, `split: ${w1?.leakWeight} / ${w2?.leakWeight}`);
  assert(w1?.leaks === 1 && w2?.leaks === 1, "the session is not counted in both weeks");
}

// Bad stored data is dropped, never thrown.
{
  const kv = memory();
  kv.setItem(KEY, "{not json");
  assert(readStore(kv).weeks.length === 0, "corrupt JSON");
  kv.setItem(
    KEY,
    JSON.stringify({ readings: [{ source: "claude" }, reading(5)], weeks: [{ start: "x" }], xpBanked: "9" }),
  );
  const store = readStore(kv);
  assert(
    store.readings.length === 1 && !store.weeks.length && store.xpBanked === 0,
    `bad entries: ${JSON.stringify(store)}`,
  );
}

if (failures.length) throw new Error(`leaderboard checks failed:\n${failures.join("\n")}`);
console.log("leaderboard checks passed");
