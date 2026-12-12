// Over-the-air updates, panel side. Rust (src-tauri/src/update/) checks
// GitHub's latest.json, verifies the signature, installs and restarts; this
// module holds what the panel shows about it and when it asks.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { createSignal } from "solid-js";
import { previewReleases } from "../mocks/releases";
import type { PublishedRelease } from "./releaseNotes";
import { isBrowserPreview } from "./usage";

export type Available = { version: string; current: string };
export type InstallKind = { kind: string; canInstall: boolean; note: string };

export type UpdateState =
  | { phase: "idle" }
  | { phase: "checking" }
  | { phase: "current"; checkedAt: number }
  | { phase: "available"; update: Available }
  | { phase: "downloading"; update: Available; downloaded: number; total: number | null }
  | { phase: "installing"; update: Available }
  | { phase: "restarting"; update: Available }
  | { phase: "failed"; update: Available | null; message: string };

const [state, setState] = createSignal<UpdateState>({ phase: "idle" });
export const updateState = state;

/** The newer version found by the last check, whatever is happening to it now. */
export function waitingUpdate(): Available | null {
  const s = state();
  return "update" in s ? s.update : null;
}

/** Downloading, installing or restarting: nothing else may start. */
export function updateBusy(): boolean {
  const p = state().phase;
  return p === "downloading" || p === "installing" || p === "restarting";
}

// ---- Automatic checks (Settings → Updates) ----

const AUTO_KEY = "tokai.updates.auto";
const FIRST_CHECK_MS = 20_000;
export const CHECK_EVERY_MS = 6 * 60 * 60_000;

export function autoCheckOn(): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) !== "0";
  } catch {
    return true;
  }
}

const [auto, setAuto] = createSignal(autoCheckOn());
export const autoCheck = auto;

export function setAutoCheck(on: boolean): void {
  setAuto(on);
  try {
    localStorage.setItem(AUTO_KEY, on ? "1" : "0");
  } catch {
    // ignore quota / private mode
  }
}

/** Checks shortly after launch, then every 6 hours, while automatic checks are on. */
export function startUpdateChecks(): () => void {
  const tick = () => auto() && void checkForUpdate(false);
  const first = window.setTimeout(tick, isBrowserPreview ? 1500 : FIRST_CHECK_MS);
  const every = window.setInterval(tick, CHECK_EVERY_MS);
  return () => {
    window.clearTimeout(first);
    window.clearInterval(every);
  };
}

// ---- Check and install ----

const preview = isBrowserPreview ? new URLSearchParams(window.location.search) : null;
const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

async function previewCheck(): Promise<Available | null> {
  await wait(900);
  if (!preview?.has("update")) return null;
  const next = previewReleases(__APP_VERSION__)[0];
  return { version: next.version, current: __APP_VERSION__ };
}

/**
 * Asks GitHub for a newer version. A background check that fails stays quiet
 * and keeps what was known; a check the user asked for says why it failed.
 */
export async function checkForUpdate(manual: boolean): Promise<void> {
  if (updateBusy() || state().phase === "checking") return;
  const before = state();
  if (manual) setState({ phase: "checking" });
  try {
    const found = isBrowserPreview ? await previewCheck() : await invoke<Available | null>("check_for_update");
    setState(found ? { phase: "available", update: found } : { phase: "current", checkedAt: Date.now() });
  } catch (err) {
    if (manual) setState({ phase: "failed", update: null, message: String(err) });
    else setState(before);
  }
}

async function previewInstall(update: Available): Promise<void> {
  const total = 84_200_000;
  for (let got = 0; got < total; got += 2_600_000) {
    setState({ phase: "downloading", update, downloaded: got, total });
    await wait(90);
  }
  setState({ phase: "installing", update });
  await wait(1400);
}

/** Downloads, installs and restarts. Rust restarts Tokai once it is installed. */
export async function installUpdate(): Promise<void> {
  const update = waitingUpdate();
  if (!update || updateBusy()) return;
  setState({ phase: "downloading", update, downloaded: 0, total: null });
  if (isBrowserPreview) {
    await previewInstall(update);
    setState({ phase: "restarting", update });
    await wait(1600);
    window.location.search = "?whatsnew=1";
    return;
  }
  const stops = [
    listen<{ downloaded: number; total: number | null }>("update-progress", ({ payload }) => {
      if (state().phase === "downloading") setState({ phase: "downloading", update, ...payload });
    }),
    listen("update-installing", () => setState({ phase: "installing", update })),
  ];
  try {
    await invoke("install_update");
    setState({ phase: "restarting", update });
  } catch (err) {
    setState({ phase: "failed", update, message: String(err) });
  } finally {
    for (const stop of stops) void stop.then((off) => off());
  }
}

let kind: Promise<InstallKind> | null = null;

/** How this copy was installed, and so whether it can update itself. */
export function installKind(): Promise<InstallKind> {
  kind ??= isBrowserPreview
    ? Promise.resolve({ kind: "appimage", canInstall: true, note: "Tokai replaces its AppImage and restarts." })
    : invoke<InstallKind>("update_install_kind");
  return kind;
}

// ---- Release notes and pages ----

let releases: Promise<PublishedRelease[]> | null = null;

function loadReleases(): Promise<PublishedRelease[]> {
  return (
    isBrowserPreview
      ? wait(500).then(() => previewReleases(__APP_VERSION__))
      : invoke<PublishedRelease[]>("get_release_notes")
  ).catch((err) => {
    releases = null; // try again next time
    throw err;
  });
}

/**
 * Published releases with their notes (GitHub, or Rust's cached copy
 * offline), read once per launch, and again when `wanted` is not on the list
 * (a release that came out since).
 */
export async function releaseList(wanted?: string): Promise<PublishedRelease[]> {
  releases ??= loadReleases();
  const list = await releases;
  if (!wanted || list.some((r) => r.version === wanted)) return list;
  releases = loadReleases();
  return releases;
}

/** The site's What's new page, open at one release. */
export function siteNotesUrl(version: string): string {
  return `https://rsaz.github.io/tokai/whats-new/#v${version}`;
}

export function githubReleaseUrl(version: string): string {
  return `https://github.com/rsaz/tokai/releases/tag/v${version}`;
}

/** Pages that open from Tokai: its site and GitHub (release notes, issues, contributors). Mirrors update/mod.rs. */
export function canOpen(url: string): boolean {
  return url.startsWith("https://rsaz.github.io/tokai/") || url.startsWith("https://github.com/");
}

/** Opens a page of Tokai's site or GitHub in the browser. */
export function openPage(url: string): void {
  if (isBrowserPreview) window.open(url, "_blank", "noopener");
  else void invoke("open_release_page", { url }).catch(() => undefined);
}

/** Browser preview: the version the sample update goes to. */
export function previewTarget(): string {
  return previewReleases(__APP_VERSION__)[0].version;
}
