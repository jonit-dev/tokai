import type { WeekInputs, WindowInput } from "./leaderboard.ts";

/**
 * The Leaderboard's score (PRD-004): pace P and clean C per week, the week score S, and the game
 * layer (XP, league, streak, badges). Computed from stored inputs every time, never stored (F8).
 * All three scores are whole numbers, so every formula shown in a tooltip adds up.
 */

/** A week ranks only with requests on this many days; fewer makes it a rest week (F5). */
const MIN_DAYS = 2;
/** P's share of S; C takes the rest. A missing part hands its share to the other (F4). */
export const PACE_SHARE = 0.6;
/**
 * A weekly limit used to this % by its reset earns full pace. The last stretch earns nothing extra,
 * so the score never asks for quota burned for its own sake, and ending with a margin is perfect.
 */
export const FULL_USE = 90;
/** A ranked week at or above this keeps the streak going. */
const STREAK_SCORE = 70;
const RECENT_WEEKS = 4;

export type BadgeId = "sniper" | "clean" | "pacemaker" | "best" | "fire";

export const BADGES: { id: BadgeId; name: string; rule: string; glyph: string }[] = [
  {
    id: "sniper",
    name: "Quota Sniper",
    rule: `A weekly limit read at its reset ends at ${FULL_USE}% or more, never locked out.`,
    glyph: "◎",
  },
  { id: "clean", name: "Clean Sheet", rule: "Efficiency 100: a ranked week with no leak session.", glyph: "✦" },
  { id: "pacemaker", name: "Pacemaker", rule: "Pace 90 or more for 3 ranked weeks in a row.", glyph: "◆" },
  { id: "best", name: "Personal Best", rule: "A week scores higher than every earlier week.", glyph: "★" },
  { id: "fire", name: "On Fire", rule: `A streak of 4 ranked weeks at ${STREAK_SCORE} or more.`, glyph: "▲" },
];

/** By the mean S of the last 4 ranked weeks. */
export const LEAGUES = [
  { name: "Bronze", min: 0 },
  { name: "Silver", min: 50 },
  { name: "Gold", min: 65 },
  { name: "Platinum", min: 80 },
  { name: "Obsidian", min: 90 },
  { name: "Token Legend", min: 95 },
] as const;

/** The league a score of `s` sits in (a week's own, or a mean). */
export function leagueFor(s: number): (typeof LEAGUES)[number] {
  return LEAGUES.filter((l) => s >= l.min).reverse()[0];
}

export type WeekScore = {
  inputs: WeekInputs;
  pace: number | null;
  clean: number | null;
  score: number | null;
  /** This week: a projection that counts toward nothing yet. */
  current: boolean;
  /** Closed, scored and with requests on at least two days. Other closed weeks are rest weeks. */
  ranked: boolean;
  badges: BadgeId[];
};

export type League = { name: string; mean: number; next: { name: string; gap: number } | null };

export type Leaderboard = {
  /** Oldest first. */
  weeks: WeekScore[];
  current: WeekScore | null;
  xp: number;
  league: League | null;
  streak: number;
  earned: Record<BadgeId, number>;
};

/**
 * One window: the used % at the reset as a share of FULL_USE (capped at 100), less the share of the
 * window spent locked out (F3).
 */
export function windowPace(w: WindowInput): number {
  return Math.min((100 * w.pct) / FULL_USE, 100) * Math.max(0, 1 - w.lockedHours / w.windowHours);
}

/** The windows' paces, each weighted by its tool's tokens at price ratios (F6). */
function weekPace(windows: WindowInput[]): number | null {
  const total = windows.reduce((n, w) => n + w.weight, 0);
  if (total > 0) return windows.reduce((n, w) => n + w.weight * windowPace(w), 0) / total;
  // No tokens measured (older than the history): the meters alone, each counted once.
  const read = windows.filter((w) => w.pct > 0);
  return read.length ? read.reduce((n, w) => n + windowPace(w), 0) / read.length : null;
}

/** C: the share of Claude and Codex weighted tokens spent outside leak sessions. */
function cleanOf(w: WeekInputs): number | null {
  return w.cleanWeight > 0 ? 100 * (1 - Math.min(w.leakWeight, w.cleanWeight) / w.cleanWeight) : null;
}

const round = (n: number | null) => (n === null ? null : Math.round(n));

function scoreWeek(inputs: WeekInputs, current: boolean): WeekScore {
  const pace = round(weekPace(inputs.windows));
  const clean = round(cleanOf(inputs));
  const score =
    pace === null ? clean : clean === null ? pace : Math.round(PACE_SHARE * pace + (1 - PACE_SHARE) * clean);
  const ranked = !current && score !== null && inputs.activeDays >= MIN_DAYS;
  return { inputs, pace, clean, score, current, ranked, badges: [] };
}

/** XP of closed weeks: 10 per point of S in each ranked week. */
export function xpOf(weeks: WeekInputs[]): number {
  return weeks.map((w) => scoreWeek(w, false)).reduce((n, w) => n + (w.ranked ? 10 * (w.score as number) : 0), 0);
}

function leagueOf(scores: number[]): League | null {
  if (!scores.length) return null;
  const mean = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
  const here = leagueFor(mean);
  const next = LEAGUES[LEAGUES.indexOf(here) + 1];
  return { name: here.name, mean, next: next ? { name: next.name, gap: next.min - mean } : null };
}

/** Score every week (oldest first) and play the game over the ranked ones. Rest weeks pause streaks. */
export function scoreBoard(inputs: WeekInputs[], xpBanked: number, currentStart: number): Leaderboard {
  const weeks = inputs.map((w) => scoreWeek(w, w.start >= currentStart));
  const earned: Record<BadgeId, number> = { sniper: 0, clean: 0, pacemaker: 0, best: 0, fire: 0 };
  let best = -1;
  let streak = 0;
  let paceRun = 0;
  for (const w of weeks) {
    if (!w.ranked) continue;
    const s = w.score as number;
    const badge = (id: BadgeId, won: boolean) => {
      if (!won) return;
      w.badges.push(id);
      earned[id]++;
    };
    // Read at the reset, never estimated: a badge is not earned on a guess.
    badge(
      "sniper",
      w.inputs.windows.some((x) => !x.estimated && x.pct >= FULL_USE && x.lockedHours === 0),
    );
    badge("clean", w.clean !== null && w.inputs.leakWeight === 0);
    paceRun = w.pace !== null && w.pace >= 90 ? paceRun + 1 : 0;
    badge("pacemaker", paceRun === 3);
    badge("best", best >= 0 && s > best);
    best = Math.max(best, s);
    streak = s >= STREAK_SCORE ? streak + 1 : 0;
    badge("fire", streak === 4);
  }
  const ranked = weeks.filter((w) => w.ranked).map((w) => w.score as number);
  return {
    weeks,
    current: weeks.find((w) => w.current) ?? null,
    xp: xpBanked + ranked.reduce((n, s) => n + 10 * s, 0),
    league: leagueOf(ranked.slice(-RECENT_WEEKS)),
    streak,
    earned,
  };
}
