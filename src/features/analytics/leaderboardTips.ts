import { compact } from "../../lib/history";
import { type Leaderboard, PACE_SHARE, type WeekScore, windowPace } from "../../lib/leaderboardScore";
import { TOOL_NAMES } from "../../lib/sessions";

/** The Leaderboard's labels and its formula tooltips (F7): each shows the formula with the week's own inputs. */

export const fmt = (n: number | null) => (n === null ? "–" : String(n));
export const round = (n: number) => String(Math.round(n));

export function weekLabel(start: number): string {
  const from = new Date(start * 1000);
  const to = new Date(from);
  to.setDate(to.getDate() + 6);
  const day = (d: Date, month: boolean) =>
    d.toLocaleDateString(undefined, month ? { month: "short", day: "numeric" } : { day: "numeric" });
  return `${day(from, true)} – ${day(to, from.getMonth() !== to.getMonth())}`;
}

/** The week the cards show: this one once it has a score, else the latest ranked one. */
export function shown(b: Leaderboard): WeekScore | null {
  if (b.current?.score != null) return b.current;
  return [...b.weeks].reverse().find((w) => w.ranked) ?? b.current;
}

export const guess = (w: WeekScore) =>
  w.inputs.windows.some((x) => x.projected)
    ? "projected"
    : w.inputs.windows.some((x) => x.estimated)
      ? "estimated"
      : "";

export function paceTip(w: WeekScore): string {
  const lines = w.inputs.windows.map((x) => {
    const tag = x.projected ? " (projected)" : x.estimated ? " (estimated)" : "";
    return `${TOOL_NAMES[x.source]}, ${x.label}: ${round(x.pct)}% used, ${round(x.lockedHours)} h locked of ${round(x.windowHours)} h → ${round(windowPace(x))}${tag}`;
  });
  return [
    `P = ${fmt(w.pace)}: each weekly limit that resets this week, weighted by its tokens at price ratios.`,
    "Pace = used % at the reset × (1 − locked hours ÷ window hours).",
    ...(lines.length ? lines : ["No weekly limit reset this week, so P is left out."]),
  ].join("\n");
}

export function cleanTip(w: WeekScore): string {
  const i = w.inputs;
  if (w.clean === null) return "No Claude or Codex tokens this week, so C is left out: only they report leak sessions.";
  return [
    `C = 100 × (1 − leak weight ÷ weight) = 100 × (1 − ${compact(Math.min(i.leakWeight, i.cleanWeight))} ÷ ${compact(i.cleanWeight)}) = ${w.clean}`,
    "Weight: Claude and Codex tokens at price ratios (input + 1.25 × cache write + 0.1 × cache read + 5 × output).",
    `Leak weight: the ${i.leaks} Checkup leak session${i.leaks === 1 ? "" : "s"} that ended this week.`,
  ].join("\n");
}

export function scoreTip(w: WeekScore): string {
  const c = 1 - PACE_SHARE;
  const formula =
    w.pace !== null && w.clean !== null
      ? `S = ${PACE_SHARE} × P + ${c} × C = ${PACE_SHARE} × ${w.pace} + ${c} × ${w.clean} = ${w.score}`
      : w.pace !== null
        ? `S = P = ${w.pace}. C is left out: no Claude or Codex tokens.`
        : w.clean !== null
          ? `S = C = ${w.clean}. P is left out: no weekly limit reset this week.`
          : "No score: no weekly limit and no Claude or Codex tokens.";
  const note = w.current
    ? "In progress: open limits are projected to their reset."
    : w.ranked
      ? ""
      : `Rest week: requests on ${w.inputs.activeDays} day(s). A week ranks with 2 or more.`;
  return [formula, note, guess(w) && !w.current ? "Pace is estimated from tokens." : ""].filter(Boolean).join("\n");
}

/** The share of input read from cache, as a percent. */
export const hitText = (hit: number | null) => (hit === null ? "–" : `${Math.round(hit * 100)}%`);

/** What the Your weeks table says after a week's dates. */
export function rowNote(w: WeekScore): string {
  if (w.current) return " in progress";
  if (!w.ranked) return " rest week";
  return guess(w) ? ` ${guess(w)}` : "";
}
