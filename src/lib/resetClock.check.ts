/**
 * Self-check for the absolute reset clock. Run: `node src/lib/resetClock.check.ts`.
 * Patterns, not exact strings, where the text follows the locale.
 */
import { backAtClock, clockTime, resetClock } from "./resetClock.ts";

const failures: string[] = [];
const assert = (ok: unknown, msg: string) => void (ok || failures.push(msg));

const DAY = 86_400;
// Local noon, so a reset later today is later than `now` but the same day.
const noon = new Date(2026, 11, 10, 12, 0, 0).getTime() / 1000;
const clock = (at: number) => clockTime(at);

// A reset later today: the time only, no weekday.
assert(resetClock(noon + 3600, noon) === clock(noon + 3600), "a reset later today has no weekday");
// A reset tomorrow: the time after a weekday (any language).
const tomorrow = noon + DAY;
const tomorrowText = resetClock(tomorrow, noon);
assert(
  tomorrowText.endsWith(` ${clock(tomorrow)}`) && tomorrowText.length > clock(tomorrow).length + 1,
  `a reset not today is prefixed with a weekday: ${tomorrowText}`,
);
// Three weeks out (a monthly limit): the date, no clock, so it cannot be read as next week.
const far = noon + 19 * DAY;
assert(!resetClock(far, noon).includes(clock(far)), `a reset weeks away shows its date: ${resetClock(far, noon)}`);
// Just after midnight is 00:05, never 24:05.
const midnight = new Date(2026, 11, 11, 0, 5, 0).getTime() / 1000;
assert(!clock(midnight).startsWith("24"), `just after midnight: ${clock(midnight)}`);
// A back time that is unknown or already past gives no clock.
assert(backAtClock(null, noon) === null, "an unknown back time has no clock");
assert(backAtClock(noon - 60, noon) === null, "a past back time has no clock");
// A future back time gives the hint: "back at" later today, "back" before a day or a date.
assert(backAtClock(noon + 3600, noon) === `back at ${clock(noon + 3600)}`, "later today: back at the clock");
assert(backAtClock(tomorrow, noon) === `back ${tomorrowText}`, "tomorrow: back and the day");

if (failures.length) throw new Error(`resetClock checks failed:\n${failures.join("\n")}`);
console.log("resetClock checks passed");
