// The views that take the panel's place for a moment: the update card and
// What's new. In Analytics they open as a dialog over it instead.
import { listen } from "@tauri-apps/api/event";
import { createSignal } from "solid-js";
import { compareVersions } from "./releaseNotes";
import { checkForUpdate, previewTarget, startUpdateChecks, updateState, waitingUpdate } from "./updates";
import { isBrowserPreview } from "./usage";

export type Takeover = { kind: "update" } | { kind: "whatsnew"; from: string | null; to: string };

const [current, setCurrent] = createSignal<Takeover | null>(null);
export const takeover = current;

/** The update card; it checks first when no update is known yet. */
export function openUpdate(): void {
  setCurrent({ kind: "update" });
  const phase = updateState().phase;
  if (phase === "idle" || phase === "current" || (phase === "failed" && !waitingUpdate())) void checkForUpdate(true);
}

/** Update checks on their schedule, and the tray's update item. Returns the stop. */
export function startUpdates(): () => void {
  const stopChecks = startUpdateChecks();
  const stopTray = isBrowserPreview ? null : listen("tray-update", () => openUpdate());
  return () => {
    stopChecks();
    void stopTray?.then((off) => off());
  };
}

/** What's new in the running version (the version chip, Settings). */
export function openWhatsNew(): void {
  setCurrent({ kind: "whatsnew", from: null, to: __APP_VERSION__ });
}

export function closeTakeover(): void {
  if (current()?.kind === "whatsnew") markSeen(__APP_VERSION__);
  setCurrent(null);
}

// ---- What's new at the first launch after an update ----

/** Browser preview: the release before the running one, to catch up from. */
function previousMinor(version: string): string {
  const [major, minor] = version.split(".").map(Number);
  return `${major}.${Math.max(0, minor - 1)}.0`;
}

const SEEN_KEY = "tokai.whatsnew.seen";

function seen(): string | null {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}

function markSeen(version: string): void {
  try {
    localStorage.setItem(SEEN_KEY, version);
  } catch {
    // ignore quota / private mode
  }
}

/**
 * Opens What's new when this launch is the first on a newer version: every
 * release since the version last seen. A first install shows nothing (it has
 * no saved figures yet); one updated from a version before What's new existed
 * has saved figures but nothing seen, and sees the running version's notes.
 * Seen is recorded when What's new closes, so quitting halfway shows it again.
 */
export function openWhatsNewAtLaunch(hadSavedFigures: boolean): void {
  if (isBrowserPreview) {
    const ask = new URLSearchParams(window.location.search).get("whatsnew");
    if (ask !== null)
      setCurrent({
        kind: "whatsnew",
        from: ask === "all" ? previousMinor(__APP_VERSION__) : __APP_VERSION__,
        to: previewTarget(),
      });
    return;
  }
  const now = __APP_VERSION__;
  const last = seen();
  // Release candidates have no notes of their own; a version that went back starts over.
  // A first install (no saved figures) has nothing new to show either.
  const quiet =
    now.includes("-") || (last !== null && compareVersions(now, last) < 0) || (last === null && !hadSavedFigures);
  if (quiet) markSeen(now);
  else if (last === null || compareVersions(now, last) > 0) setCurrent({ kind: "whatsnew", from: last, to: now });
}
