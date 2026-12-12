import type { UsageLimit } from "./types";

export type Pace = {
  /** Share of the window gone, 0–1: where an even pace would be now (the bar's mark). */
  elapsed: number;
  /** Use runs more than 10 points ahead of an even pace. */
  ahead: boolean;
  spent: boolean;
};

/**
 * How much of a limit's window has passed, and whether use runs ahead of an even burn.
 * The even-pace mark on every limit bar, in the panel and on Analytics → Limits (#76).
 * Null without a reset time and a window length: those bars show their fill only.
 */
export function limitPace(
  limit: Pick<UsageLimit, "resetsAt" | "windowSecs" | "usedPercent">,
  nowSecs = Date.now() / 1000,
): Pace | null {
  if (!limit.resetsAt || !limit.windowSecs || limit.windowSecs <= 0) return null;
  const elapsed = Math.min(1, Math.max(0, 1 - (limit.resetsAt - nowSecs) / limit.windowSecs));
  const spent = limit.usedPercent >= 100;
  return { elapsed, spent, ahead: !spent && limit.usedPercent / 100 > elapsed + 0.1 };
}
