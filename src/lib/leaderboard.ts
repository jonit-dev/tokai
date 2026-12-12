import { projectLimit, tokensBetween, weeklyOf } from "./burn.ts";
import { type Leaderboard, scoreBoard, xpOf } from "./leaderboardScore.ts";
import type { HourBucket, LeakSession, ProviderUsage, SourceId, UsageHistory, UsageSnapshot } from "./types.ts";

/**
 * Leaderboard inputs (PRD-004): the user's weeks, each made of its weekly windows' final used %, its
 * Claude and Codex leak share and a few stats. Tokai keeps no meter history, so the recorder keeps
 * each weekly window's last reading while Tokai runs, and a closed week's inputs are frozen into
 * `tokai.leaderboard.v1`. These are derived results, never token history and never scores: a formula
 * change rescores every week the same way (F8).
 *
 * Imports only `burn.ts` (itself import-free) and the score module, and takes a storage argument,
 * so `node --import tsx --test src/lib/leaderboard.check.ts` runs it.
 */

type Source = Exclude<SourceId, "all">;
type KV = Pick<Storage, "getItem" | "setItem">;
const HOUR = 3600;
const DAY = 86_400;
/** The history's reach (HISTORY_DAYS in history.ts, which cannot be imported in Node). */
const HISTORY_SECS = 30 * DAY;
/** A last reading this close to the reset is the final figure; an older one is estimated. */
const NEAR_RESET = HOUR;
/** Two ends this close are one window: Codex's reset time drifts a few seconds per read. */
const SAME_END = 12 * HOUR;
/** Frozen weeks older than this leave the store; their XP stays in `xpBanked`. */
const KEEP_SECS = 52 * 7 * DAY;
const STORE_KEY = "tokai.leaderboard.v1";

/** The last reading of one tool's weekly window, and the first time it read 100%. */
export type Reading = {
  source: Source;
  label: string;
  start: number;
  end: number;
  pct: number;
  at: number;
  fullAt: number | null;
};

/** One weekly window's part of the week's pace. */
export type WindowInput = {
  source: Source;
  label: string;
  end: number;
  /** Used % at the reset (projected while the window is open). */
  pct: number;
  lockedHours: number;
  windowHours: number;
  /** The tool's tokens in the window at price ratios: how much this window counts (F6). */
  weight: number;
  /** Topped up from tokens, or backfilled, instead of read at the reset. */
  estimated: boolean;
  /** Still open: the figures are a projection. */
  projected: boolean;
};

/** Everything a week's score is made from. */
export type WeekInputs = {
  /** Monday 00:00 local time, unix seconds. */
  start: number;
  windows: WindowInput[];
  /** Claude and Codex tokens at price ratios, and the part spent in leak sessions. */
  cleanWeight: number;
  leakWeight: number;
  leaks: number;
  activeDays: number;
  /** A stat only, never score (F2): fresh tokens. */
  tokens: number;
};

export type Store = { readings: Reading[]; weeks: WeekInputs[]; xpBanked: number };

/** Monday 00:00 local time of the week holding `t`. */
export function weekStart(t: number): number {
  const d = new Date(t * 1000);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime() / 1000;
}

/** The next Monday 00:00 (a week can be 167 or 169 hours around a clock change). */
export function weekEnd(start: number): number {
  const d = new Date(start * 1000);
  d.setDate(d.getDate() + 7);
  return d.getTime() / 1000;
}

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const nums = (o: unknown, keys: string[]) =>
  typeof o === "object" && o !== null && keys.every((k) => num((o as Record<string, unknown>)[k]));
const strs = (o: Record<string, unknown>) => typeof o.source === "string" && typeof o.label === "string";
const isReading = (r: unknown): r is Reading =>
  nums(r, ["start", "end", "pct", "at"]) &&
  strs(r as Record<string, unknown>) &&
  ((r as Reading).fullAt === null || num((r as Reading).fullAt));
const isWindow = (w: unknown): w is WindowInput =>
  nums(w, ["end", "pct", "lockedHours", "windowHours", "weight"]) &&
  strs(w as Record<string, unknown>) &&
  typeof (w as WindowInput).estimated === "boolean";
const isWeek = (w: unknown): w is WeekInputs =>
  nums(w, ["start", "cleanWeight", "leakWeight", "leaks", "activeDays", "tokens"]) &&
  Array.isArray((w as WeekInputs).windows) &&
  (w as WeekInputs).windows.every(isWindow);

/** The saved store. Bad or unknown entries are dropped, never thrown. */
export function readStore(storage: KV): Store {
  try {
    const raw = JSON.parse(storage.getItem(STORE_KEY) ?? "null") as Record<string, unknown> | null;
    const list = (v: unknown) => (Array.isArray(v) ? v : []);
    return {
      readings: list(raw?.readings).filter(isReading),
      weeks: list(raw?.weeks).filter(isWeek),
      xpBanked: num(raw?.xpBanked) ? raw.xpBanked : 0,
    };
  } catch {
    return { readings: [], weeks: [], xpBanked: 0 };
  }
}

function writeStore(storage: KV, store: Store): void {
  try {
    storage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    // Storage full or blocked: the next read starts from the history alone.
  }
}

const sameWindow = (r: Reading, source: Source, end: number) => r.source === source && Math.abs(r.end - end) < SAME_END;

/** Keep each tool's weekly window's last reading (its `fetchedAt`) and the first time it read 100%. */
export function recordReadings(providers: ProviderUsage[], storage: KV): void {
  const store = readStore(storage);
  let changed = false;
  for (const p of providers) {
    const w = weeklyOf(p);
    const at = p.fetchedAt;
    if (!w || !at || at > w.end || p.status === "not_set_up") continue;
    const old = store.readings.find((r) => sameWindow(r, w.source, w.end));
    if (old && at <= old.at) continue; // a failed read keeps its old figures: nothing new
    const pct = w.limit.usedPercent;
    const next: Reading = {
      source: w.source,
      label: w.limit.label,
      start: w.start,
      end: w.end,
      pct,
      at,
      fullAt: old?.fullAt ?? (pct >= 100 ? at : null),
    };
    store.readings = [...store.readings.filter((r) => r !== old), next];
    changed = true;
  }
  if (changed) writeStore(storage, store);
}

/** Tokens at list-price ratios, as Checkup's session weight (`stats.rs`, `FileStats::turn`). Keep both in step. */
export function priceWeight(b: HourBucket): number {
  return b.input + 1.25 * b.cacheWrite + 0.1 * b.cacheRead + 5 * b.output;
}

function weightBetween(buckets: HourBucket[], source: Source, from: number, to: number): number {
  let sum = 0;
  for (const b of buckets) if (b.source === source && b.hour >= from && b.hour < to) sum += priceWeight(b);
  return sum;
}

/**
 * The tokens after `from`, at `ratio` % per token (burn.ts's method), added to `pct` up to `to`.
 * The slot that reaches 100% starts the lockout.
 */
function topUp(buckets: HourBucket[], source: Source, pct: number, from: number, to: number, ratio: number) {
  const mine = buckets
    .filter((b) => b.source === source && b.hour >= from && b.hour < to)
    .sort((a, b) => a.hour - b.hour);
  let fullAt: number | null = null;
  for (const b of mine) {
    if (pct >= 100) break;
    pct += ratio * (b.input + b.output + b.cacheWrite);
    if (pct >= 100) fullAt = Math.min(b.hour + 900, to);
  }
  return { pct: Math.min(pct, 100), fullAt };
}

const windowInput = (source: Source, label: string, start: number, end: number, buckets: HourBucket[]) => ({
  source,
  label,
  end,
  windowHours: (end - start) / HOUR,
  weight: weightBetween(buckets, source, start, end),
});
const locked = (end: number, fullAt: number | null) => (fullAt === null ? 0 : Math.max(0, end - fullAt) / HOUR);

/** A closed window from its last reading, topped up with the tokens after it when Tokai was not running near the reset. */
function closedWindow(r: Reading, buckets: HourBucket[]): WindowInput {
  const before = tokensBetween(buckets, r.source, r.start, r.at);
  const late = r.fullAt === null ? topUp(buckets, r.source, r.pct, r.at, r.end, before > 0 ? r.pct / before : 0) : null;
  return {
    ...windowInput(r.source, r.label, r.start, r.end, buckets),
    pct: late?.pct ?? r.pct,
    lockedHours: locked(r.end, r.fullAt ?? late?.fullAt ?? null),
    estimated: r.end - r.at > NEAR_RESET,
    projected: false,
  };
}

/** Each tool's past windows still inside the history with no reading: today's %-per-token ratio. Estimated. */
function backfill(providers: ProviderUsage[], buckets: HourBucket[], readings: Reading[], now: number): WindowInput[] {
  const out: WindowInput[] = [];
  for (const p of providers) {
    const w = weeklyOf(p);
    const used = w ? tokensBetween(buckets, w.source, w.start, Math.min(now, w.seenAt ?? now)) : 0;
    if (!w || used <= 0 || w.limit.usedPercent <= 0) continue;
    const len = w.end - w.start;
    for (let end = w.start; end - len >= now - HISTORY_SECS; end -= len) {
      if (readings.some((r) => sameWindow(r, w.source, end))) continue;
      const full = topUp(buckets, w.source, 0, end - len, end, w.limit.usedPercent / used);
      const base = windowInput(w.source, w.limit.label, end - len, end, buckets);
      out.push({ ...base, pct: full.pct, lockedHours: locked(end, full.fullAt), estimated: true, projected: false });
    }
  }
  return out;
}

/** Open windows, projected to their reset (`projectLimit`); a spent one is locked from when it first read 100%. */
function openWindows(
  providers: ProviderUsage[],
  buckets: HourBucket[],
  readings: Reading[],
  now: number,
): WindowInput[] {
  return providers.flatMap((p) => {
    const w = weeklyOf(p);
    if (!w || w.end <= now) return [];
    const used = w.limit.usedPercent;
    const proj = used >= 100 ? null : projectLimit(p, w.limit, buckets, now);
    const fullAt =
      used >= 100 ? (readings.find((r) => sameWindow(r, w.source, w.end))?.fullAt ?? now) : (proj?.runsOutAt ?? null);
    const pct = used >= 100 || proj?.runsOutAt ? 100 : (proj?.endPct ?? used);
    return [
      {
        ...windowInput(w.source, w.limit.label, w.start, w.end, buckets),
        pct,
        lockedHours: locked(w.end, fullAt),
        estimated: true,
        projected: true,
      },
    ];
  });
}

/**
 * The share of a leak session's weight that falls in [start, end): its weight is the whole
 * session's (`stats.rs`), so a session that ran across weeks is split by time, not put in its last.
 */
export function leakShare(l: Pick<LeakSession, "firstAt" | "lastAt">, start: number, end: number): number {
  const first = Math.min(l.firstAt, l.lastAt);
  if (l.lastAt <= first) return l.lastAt >= start && l.lastAt < end ? 1 : 0;
  return Math.max(0, Math.min(l.lastAt, end) - Math.max(first, start)) / (l.lastAt - first);
}

/** Every week from the history's first to this one, with the windows that end in it. */
export function weekInputs(
  history: UsageHistory,
  providers: ProviderUsage[],
  readings: Reading[],
  now: number,
): WeekInputs[] {
  const { buckets } = history;
  const windows = [
    ...readings.filter((r) => r.end <= now).map((r) => closedWindow(r, buckets)),
    ...backfill(providers, buckets, readings, now),
    ...openWindows(providers, buckets, readings, now),
  ];
  // A reduce, not Math.min(...): a month of buckets is more arguments than WebKit takes.
  const first = [...buckets.map((b) => b.hour), ...windows.map((w) => w.end)].reduce((a, b) => Math.min(a, b), now);
  const weeks: WeekInputs[] = [];
  for (let start = weekStart(first - 1); start <= now; start = weekEnd(start)) {
    const end = weekEnd(start);
    const inWeek = buckets.filter((b) => b.hour >= start && b.hour < end);
    const clean = inWeek.filter((b) => b.source === "claude" || b.source === "codex");
    const leaks = (history.leaks ?? [])
      .map((l) => ({ weight: l.weight * leakShare(l, start, end) }))
      .filter((l) => l.weight > 0);
    const days = new Set(inWeek.filter((b) => b.requests > 0).map((b) => new Date(b.hour * 1000).toDateString()));
    const total = (f: (b: HourBucket) => number) => inWeek.reduce((n, b) => n + f(b), 0);
    weeks.push({
      start,
      windows: windows.filter((w) => w.end > start && w.end <= end),
      cleanWeight: clean.reduce((n, b) => n + priceWeight(b), 0),
      leakWeight: leaks.reduce((n, l) => n + l.weight, 0),
      leaks: leaks.length,
      activeDays: days.size,
      tokens: total((b) => b.input + b.output + b.cacheWrite),
    });
  }
  return weeks;
}

/**
 * The leaderboard: frozen weeks from the store, the rest from the history. Closed weeks the history
 * has read past are frozen (their readings go), so they keep their figures after the history moves on.
 * Nothing freezes while tools are still being checked (a first launch): their limits drive the backfill.
 */
export function readLeaderboard(
  history: UsageHistory | null,
  snapshot: Pick<UsageSnapshot, "providers" | "pending">,
  now: number,
  storage: KV,
): Leaderboard {
  const store = readStore(storage);
  const frozen = new Set(store.weeks.map((w) => w.start));
  const live = history
    ? weekInputs(history, snapshot.providers, store.readings, now).filter((w) => !frozen.has(w.start))
    : [];
  const settled = history && !snapshot.pending?.length;
  const closing = live.filter((w) => settled && weekEnd(w.start) <= Math.min(history.readAt, now));
  const old = store.weeks.filter((w) => w.start < now - KEEP_SECS);
  if (closing.length || old.length) {
    const kept = [...store.weeks.filter((w) => !old.includes(w)), ...closing];
    const done = new Set(kept.map((w) => w.start));
    writeStore(storage, {
      readings: store.readings.filter((r) => !done.has(weekStart(r.end - 1)) && r.end >= now - KEEP_SECS),
      weeks: kept,
      xpBanked: store.xpBanked + xpOf(old),
    });
    store.weeks = kept;
    store.xpBanked += xpOf(old);
  }
  const weeks = [...store.weeks, ...live.filter((w) => !closing.includes(w))].sort((a, b) => a.start - b.start);
  return scoreBoard(weeks, store.xpBanked, weekStart(now));
}
