/**
 * Self-check for the backdrop reader's lifecycle. Run: `node src/lib/backdropReader.check.ts` (Node 22.18+).
 */
import {
  DEADLINE_MS,
  EVERY_MS,
  MISSES,
  MOVED_MS,
  type Readability,
  type Sample,
  startReader,
} from "./backdropReader.ts";

const failures: string[] = [];
const assert = (ok: unknown, msg: string) => void (ok || failures.push(msg));
const last = <T>(xs: T[]): T | undefined => xs[xs.length - 1];
const tick = () => new Promise((r) => setTimeout(r, 0));

const WORST = 0.8;
/** A fake platform: scripted samples, manual timers, and a floor that is the backdrop's top gray. */
function fake(samples: Sample[], supported = true) {
  const timers = new Map<number, { run: () => void; ms: number }>();
  let next = 0;
  let wake: (ms: number) => void = () => undefined;
  let subscribed = false;
  let calls = 0;
  let release: (() => void) | null = null;
  let hold = false;
  const reports: Readability[] = [];
  const floors: number[] = [];
  const io = {
    supported,
    sample: () => {
      calls++;
      const s = samples.shift() ?? { state: "unknown" as const };
      if (!hold) return Promise.resolve(s);
      return new Promise<Sample>((resolve) => {
        release = () => resolve(s);
      });
    },
    floorFor: (b: { lo: number; hi: number } | undefined) => (b ? Math.max(0.4, b.hi * 0.6) : WORST),
    subscribe: (w: (ms: number) => void) => {
      wake = w;
      subscribed = true;
      return () => {
        subscribed = false;
      };
    },
    setTimer: (run: () => void, ms: number) => {
      timers.set(++next, { run, ms });
      return next;
    },
    clearTimer: (t: unknown) => void timers.delete(t as number),
    report: (r: Readability) => void reports.push(r),
  };
  return {
    io,
    floors,
    reports,
    onFloor: (f: number) => void floors.push(f),
    timers,
    wake: (ms: number) => wake(ms),
    subscribed: () => subscribed,
    calls: () => calls,
    hold: (on: boolean) => {
      hold = on;
    },
    release: () => release?.(),
    /** Fires the only pending timer and lets the read finish. */
    async fire() {
      const first = [...timers][0];
      if (!first) return void failures.push("expected a pending timer, found none");
      const [id, t] = first;
      timers.delete(id);
      t.run();
      await tick();
      await tick();
    },
  };
}

// A real reading: worst case first (no unreadable flash), then the desktop's floor; polls while shown.
{
  const f = fake([{ state: "ok", lo: 0, hi: 0.5 }]);
  startReader(null, f.onFloor, f.io);
  await tick();
  assert(f.floors[0] === WORST, `first floor should be the worst case, got ${f.floors[0]}`);
  assert(f.floors[1] === 0.4, `then the measured floor, got ${f.floors}`);
  assert(last(f.reports)?.fromDesktop === true, "reports a desktop reading");
  assert(f.timers.size === 1 && [...f.timers.values()][0].ms === EVERY_MS, "keeps reading while shown");
}

// Hidden: no timer until the window moves, gains focus or shows.
{
  const f = fake([{ state: "ok", lo: 0, hi: 0.5 }, { state: "hidden" }, { state: "ok", lo: 1, hi: 1 }]);
  startReader(null, f.onFloor, f.io);
  await tick();
  await f.fire();
  assert(f.timers.size === 0, "a hidden window must not be polled");
  f.wake(0);
  await f.fire();
  assert(last(f.floors) === 0.6, `showing again reads at once and raises the floor, got ${f.floors}`);
}

// Unsupported desktop: worst case, never polled again.
{
  const f = fake([{ state: "unsupported" }]);
  startReader(null, f.onFloor, f.io);
  await tick();
  f.wake(0);
  assert(f.timers.size === 0 && f.calls() === 1, "unsupported must stop all reading");
  assert(last(f.floors) === WORST && last(f.reports)?.supported === false, "unsupported uses the worst case");
}

// Not in the app (browser preview): worst case, nothing read, nothing subscribed.
{
  const f = fake([], false);
  startReader(null, f.onFloor, f.io);
  await tick();
  assert(f.calls() === 0 && !f.subscribed() && f.floors[0] === WORST, "no platform reading: worst case only");
}

// Failed readings: a short hiccup keeps the floor; MISSES in a row fall back to the worst case.
{
  const f = fake([
    { state: "ok", lo: 0, hi: 0.5 },
    ...Array.from({ length: MISSES }, () => ({ state: "unknown" }) as const),
  ]);
  startReader(null, f.onFloor, f.io);
  await tick();
  for (let i = 1; i < MISSES; i++) await f.fire();
  assert(last(f.floors) === 0.4, `a hiccup keeps the measured floor, got ${f.floors}`);
  await f.fire();
  assert(last(f.floors) === WORST, `${MISSES} failures fall back to the worst case, got ${f.floors}`);
}

// A move during a reading is not lost: one more reading follows right after.
{
  const f = fake([
    { state: "ok", lo: 0, hi: 0.5 },
    { state: "ok", lo: 1, hi: 1 },
  ]);
  f.hold(true);
  startReader(null, f.onFloor, f.io);
  f.wake(MOVED_MS);
  const others = [...f.timers.values()].filter((t) => t.ms !== DEADLINE_MS);
  assert(others.length === 0 && f.calls() === 1, "a wake during a reading does not start a second one");
  f.release();
  await tick();
  assert([...f.timers.values()][0]?.ms === MOVED_MS, "the reading after a move comes soon, not after a full period");
}

// Stop: nothing fires afterwards, even a reading still in flight.
{
  const f = fake([{ state: "ok", lo: 1, hi: 1 }]);
  f.hold(true);
  const stop = startReader(null, f.onFloor, f.io);
  const before = f.floors.length;
  stop();
  f.release();
  await tick();
  assert(f.floors.length === before && f.timers.size === 0 && !f.subscribed(), "stop ends all reading");
}

// A restart (theme change) starts from the floor in force: no drop to the worst case first.
{
  const f = fake([{ state: "ok", lo: 0, hi: 0.5 }]);
  startReader(0.5, f.onFloor, f.io);
  await tick();
  assert(!f.floors.includes(WORST), `a restart must not flash the worst case, got ${f.floors}`);
}

// A reading that never answers (stalled X server or IPC) after a low floor: a deadline counts it as
// failed, no second native call starts while it hangs, MISSES later the floor falls back to the
// worst case, and its late answer does not bring the old floor back.
{
  const f = fake([
    { state: "ok", lo: 0, hi: 0.5 },
    { state: "ok", lo: 0, hi: 0 },
  ]);
  const stop = startReader(null, f.onFloor, f.io);
  await tick();
  assert(last(f.floors) === 0.4, `starts from a measured low floor, got ${f.floors}`);
  f.hold(true);
  await f.fire(); // the periodic reading: its native call hangs
  assert(f.calls() === 2, `one native call per reading, got ${f.calls()}`);
  assert(f.timers.size === 1, "a hanging reading keeps a deadline timer");
  for (let i = 0; i < MISSES; i++) {
    await f.fire();
    for (let w = 0; w < 3; w++) f.wake(0);
  }
  assert(last(f.floors) === WORST, `a hung reading must fall back to the worst case, got ${f.floors}`);
  assert(f.calls() === 2, `no new native call while one hangs, got ${f.calls()}`);
  f.release(); // the stale answer (black desktop) arrives late
  await tick();
  await tick();
  assert(last(f.floors) === WORST, `a late answer must not lower the floor, got ${f.floors}`);
  stop();
  assert(f.timers.size === 0 && !f.subscribed(), "stop clears the deadline and every timer");
}

// Stop while a native call hangs: the deadline timer goes too.
{
  const f = fake([{ state: "ok", lo: 1, hi: 1 }]);
  f.hold(true);
  const stop = startReader(null, f.onFloor, f.io);
  stop();
  assert(f.timers.size === 0, "stop during a hanging reading leaves no timer");
}

if (failures.length) throw new Error(`backdropReader checks failed:\n${failures.join("\n")}`);
console.log("backdropReader checks passed");
