/**
 * Self-check for the even-pace mark on limit bars (#76). Run: `node src/lib/limitPace.check.ts`.
 * Prints "limitPace checks passed" or throws on the first failure.
 */
import { limitPace } from "./limitPace.ts";

const failures: string[] = [];
function assert(ok: unknown, msg: string) {
  if (!ok) failures.push(msg);
}
const now = 1_000_000;
const HOUR = 3600;

// A 5-hour window with 2 hours left: 60% of it gone, by the hour, not by the day.
const fiveHour = limitPace({ usedPercent: 30, resetsAt: now + 2 * HOUR, windowSecs: 5 * HOUR }, now);
assert(fiveHour && Math.abs(fiveHour.elapsed - 0.6) < 1e-9, `5-hour window: elapsed ${fiveHour?.elapsed}, want 0.6`);
assert(fiveHour && !fiveHour.ahead, "30% used with 60% gone is not ahead");

const weekly = limitPace({ usedPercent: 50, resetsAt: now + 6 * 24 * HOUR, windowSecs: 7 * 24 * HOUR }, now);
assert(weekly?.ahead, "50% used a day into a week is ahead of pace");
assert(limitPace({ usedPercent: 100, resetsAt: now + HOUR, windowSecs: 5 * HOUR }, now)?.spent, "100% is spent");

// Edges: a window just begun, one already over, and limits with no window (no mark).
assert(limitPace({ usedPercent: 0, resetsAt: now + 5 * HOUR, windowSecs: 5 * HOUR }, now)?.elapsed === 0, "start: 0");
assert(
  limitPace({ usedPercent: 0, resetsAt: now - HOUR, windowSecs: 5 * HOUR }, now)?.elapsed === 1,
  "past: capped at 1",
);
assert(limitPace({ usedPercent: 40, resetsAt: now + HOUR }, now) === null, "no window length, no mark");
assert(limitPace({ usedPercent: 40, windowSecs: 5 * HOUR }, now) === null, "no reset time, no mark");

if (failures.length) throw new Error(`limitPace checks failed:\n${failures.join("\n")}`);
console.log("limitPace checks passed");
