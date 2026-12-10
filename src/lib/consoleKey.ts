import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { isBrowserPreview } from "./usage";

/**
 * Tokai's own Claude Console Admin key, for the API row's spend (issue #26).
 * Rust keeps it in an owner-only file and only ever hands back a hint ("…a1b2").
 */

/** The saved key's hint, or null when there is none (always null in the browser preview). */
export async function consoleKeyHint(): Promise<string | null> {
  if (isBrowserPreview) return null;
  return (await invoke<string | null>("console_key_hint")) ?? null;
}

/** Saves the key, refreshes the snapshot so the API row fills in, and returns its hint. */
export async function saveConsoleKey(key: string): Promise<string> {
  const hint = await invoke<string>("save_console_key", { key });
  await emit("tray-refresh");
  return hint;
}

/** Deletes the key file; the API row goes back to the included-credit note. */
export async function removeConsoleKey(): Promise<void> {
  await invoke("remove_console_key");
  await emit("tray-refresh");
}
