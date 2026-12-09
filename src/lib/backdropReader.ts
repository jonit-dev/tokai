import { type Backdrop, settleFloor } from "./readability";

/** One reading from Rust `sample_backdrop`. */
export type Sample = { state: "ok"; lo: number; hi: number } | { state: "hidden" | "unknown" | "unsupported" };

/** Where a floor came from, for Settings. */
export type Readability = { floor: number; fromDesktop: boolean; supported: boolean };

/** What the reader needs from the platform; tests pass fakes. */
export type ReaderIO = {
  supported: boolean;
  sample: () => Promise<Sample>;
  /** The readable floor over a backdrop, or over any backdrop when undefined. */
  floorFor: (backdrop: Backdrop | undefined) => number;
  /** Calls `wake(ms)` when the window moves, gains focus or shows; returns the unsubscribe. */
  subscribe: (wake: (ms: number) => void) => () => void;
  setTimer: (run: () => void, ms: number) => unknown;
  clearTimer: (timer: unknown) => void;
  report: (state: Readability) => void;
};

/** While the window shows: one reading this often, to follow a changing desktop. */
export const EVERY_MS = 3000;
/** After the window moves: wait this long for it to settle, then read. */
export const MOVED_MS = 400;
/** Failed readings in a row before the floor falls back to "any desktop". */
export const MISSES = 3;
/** A reading with no answer by then counts as failed (a stalled X server or IPC never answers). */
export const DEADLINE_MS = 1500;

/**
 * Keeps translucent text readable: reads the desktop around the window when the
 * platform allows it, otherwise assumes any desktop, and reports the readable
 * opacity floor through `onFloor` whenever it changes. Reads only while the
 * window shows; stops when it hides and resumes when it moves, gains focus or
 * shows. Returns the stop function.
 */
export function startReader(start: number | null, onFloor: (floor: number) => void, io: ReaderIO): () => void {
  let floor = start;
  let stopped = false;
  let supported = io.supported;
  let timer: unknown;
  let reading = false;
  /** Readings in a row that failed; past MISSES the floor stops trusting an old reading. */
  let misses = 0;
  /** An event asked for a reading while one ran: read again right after it. */
  let pending = false;
  /** A native call has not answered yet. It cannot be cancelled, so no second one starts beside it. */
  let nativeBusy = false;
  let deadline: unknown;

  /** One reading, failed after DEADLINE_MS; a late answer is dropped (the race has settled). */
  const sampleWithDeadline = (): Promise<Sample> => {
    if (nativeBusy) return Promise.resolve({ state: "unknown" });
    nativeBusy = true;
    const call = io
      .sample()
      .catch((): Sample => ({ state: "unknown" }))
      .finally(() => {
        nativeBusy = false;
      });
    const late = new Promise<Sample>((resolve) => {
      deadline = io.setTimer(() => resolve({ state: "unknown" }), DEADLINE_MS);
    });
    return Promise.race([call, late]).finally(() => io.clearTimer(deadline));
  };

  const publish = (backdrop: Backdrop | undefined) => {
    const next = settleFloor(floor, io.floorFor(backdrop));
    io.report({ floor: next, fromDesktop: backdrop !== undefined, supported });
    if (next !== floor) {
      floor = next;
      onFloor(next);
    }
  };

  const schedule = (ms: number) => {
    io.clearTimer(timer);
    if (!stopped && supported) timer = io.setTimer(read, ms);
  };
  const wake = (ms: number) => {
    if (reading) pending = true;
    else schedule(ms);
  };

  const handle = (sample: Sample) => {
    if (sample.state === "unsupported") supported = false;
    misses = sample.state === "unknown" ? misses + 1 : 0;
    if (sample.state === "ok") publish({ lo: sample.lo, hi: sample.hi });
    // No reading: keep the floor in force for a moment; without one (or never a reading), assume any desktop.
    else if (!supported || floor === null || misses >= MISSES) publish(undefined);
  };

  async function read() {
    if (stopped) return;
    if (reading) {
      pending = true;
      return;
    }
    reading = true;
    const sample = await sampleWithDeadline();
    reading = false;
    if (stopped) return;
    handle(sample);
    // Hidden: stop until the window moves, gains focus or shows again.
    if (pending) schedule(MOVED_MS);
    else if (sample.state !== "hidden") schedule(EVERY_MS);
    pending = false;
  }

  if (!supported) {
    publish(undefined);
    return () => undefined;
  }
  // Until the first reading lands, err on the readable side (no unreadable flash at startup).
  if (floor === null) publish(undefined);
  const unsubscribe = io.subscribe(wake);
  void read();
  return () => {
    stopped = true;
    io.clearTimer(timer);
    io.clearTimer(deadline);
    unsubscribe();
  };
}
