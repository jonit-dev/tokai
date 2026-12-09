import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { createEffect, createMemo, createSignal, onCleanup, onMount, untrack } from "solid-js";
import { type Backdrop, settleFloor } from "./readability";
import { type Appearance, applyTheme, getThemeById, readabilityFloor } from "./theme";
import type { ThemeTokens } from "./types";

/** One reading from Rust `sample_backdrop`. */
type Sample = { state: "ok"; lo: number; hi: number } | { state: "hidden" | "unknown" | "unsupported" };

/** The last floor and where it came from. Kept after a stop, so a restart (theme change) starts from it. */
export type Readability = { floor: number; fromDesktop: boolean; supported: boolean };

const [readability, setReadability] = createSignal<Readability | null>(null);

export { readability };

/** While the window shows: one reading this often, to follow a changing desktop. */
const EVERY_MS = 3000;
/** After the window moves: wait this long for it to settle, then read. */
const MOVED_MS = 400;

async function takeSample(): Promise<Sample> {
  try {
    return await invoke<Sample>("sample_backdrop");
  } catch {
    return { state: "unknown" };
  }
}

/**
 * Keeps translucent text readable: reads the desktop around the window when the
 * platform allows it, otherwise assumes any desktop, and reports the readable
 * opacity floor through `onFloor` whenever it changes. Reads only while the
 * window shows; stops when it hides and resumes when it moves or gains focus.
 * Returns the stop function.
 */
function watchReadability(theme: ThemeTokens, start: number | null, onFloor: (floor: number) => void) {
  let floor = start;
  let stopped = false;
  let supported = isTauri();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let reading = false;

  const publish = (backdrop: Backdrop | undefined) => {
    const next = settleFloor(floor, readabilityFloor(theme, backdrop));
    setReadability({ floor: next, fromDesktop: backdrop !== undefined, supported });
    if (next !== floor) {
      floor = next;
      onFloor(next);
    }
  };

  const schedule = (ms: number) => {
    clearTimeout(timer);
    if (!stopped && supported) timer = setTimeout(read, ms);
  };

  async function read() {
    if (stopped || reading) return;
    reading = true;
    const sample = await takeSample();
    reading = false;
    if (stopped) return;
    if (sample.state === "unsupported") supported = false;
    if (sample.state === "ok") publish({ lo: sample.lo, hi: sample.hi });
    // No reading: keep the floor in force; with none yet (or never a reading), assume any desktop.
    else if (!supported || floor === null) publish(undefined);
    // Hidden: stop until the window moves, gains focus or shows again.
    if (sample.state !== "hidden") schedule(EVERY_MS);
  }

  if (!supported) {
    publish(undefined);
    return () => undefined;
  }
  const win = getCurrentWindow();
  const wake = (ms: number) => () => schedule(ms);
  const unlisten = [win.onMoved(wake(MOVED_MS)), win.onFocusChanged(wake(0))];
  const onVisible = () => document.visibilityState === "visible" && schedule(0);
  document.addEventListener("visibilitychange", onVisible);
  void read();
  return () => {
    stopped = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisible);
    for (const stop of unlisten) void stop.then((off) => off());
  };
}

/**
 * Runs the watcher while translucency and "Keep text readable" are both on, and
 * restarts it on a theme change. Applies the theme on mount and on each new floor;
 * returns the floor in force (null when off).
 */
export function createReadableFloor(themeId: () => string, appearance: () => Appearance): () => number | null {
  const watched = createMemo(() => (appearance().translucent && appearance().readable ? themeId() : null));
  const floor = () => (watched() === null ? null : (readability()?.floor ?? null));
  const apply = (next: number) => applyTheme(getThemeById(untrack(themeId)), untrack(appearance), next);
  onMount(() => applyTheme(getThemeById(themeId()), appearance(), floor()));
  createEffect(() => {
    const id = watched();
    if (id !== null) onCleanup(watchReadability(getThemeById(id), untrack(floor), apply));
  });
  return floor;
}
