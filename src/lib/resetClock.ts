/**
 * The absolute local reset time for a blocked limit: the clock time, prefixed
 * with a weekday when the reset is not today, or the date alone when it is a
 * week or more away. Pure, so `node src/lib/resetClock.check.ts` can check it.
 */

const DAY = 86_400;

/** Clock time of `at` (unix seconds), in the user's locale, on a 24-hour clock (00:05, never 24:05). */
export function clockTime(at: number): string {
  return new Date(at * 1000).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

const sameDay = (at: number, now: number) => new Date(at * 1000).toDateString() === new Date(now * 1000).toDateString();

/**
 * Clock text for a reset: "18:25" later today, "Fri 18:25" within six days, "Dec 30" further
 * out (a monthly limit), where a weekday alone would not say which week.
 */
export function resetClock(at: number, now: number): string {
  const date = new Date(at * 1000);
  if (sameDay(at, now)) return clockTime(at);
  if (at - now < 6 * DAY) return `${date.toLocaleDateString(undefined, { weekday: "short" })} ${clockTime(at)}`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/**
 * The "back …" hint for a blocked limit: "back at 18:25", "back Fri 18:25", "back Dec 30".
 * Null when the reset is unknown or already past: never an invented time.
 */
export function backAtClock(backAt: number | null, now: number): string | null {
  if (backAt === null || backAt <= now) return null;
  const clock = resetClock(backAt, now);
  return sameDay(backAt, now) ? `back at ${clock}` : `back ${clock}`;
}
