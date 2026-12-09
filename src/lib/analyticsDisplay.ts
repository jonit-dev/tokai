import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { toggleAnalyticsFullscreen } from "./windowMode";

const STORAGE_KEY = "tokai.analytics.display";
const BASE_FONT_PX = 13;

export type AnalyticsDisplay = {
  /** Multiplies root font size in Analytics (text and spacing). */
  textScale: number;
  /** Webview page zoom (Tauri) or CSS zoom (browser preview). */
  pageZoom: number;
};

export const DEFAULT_ANALYTICS_DISPLAY: AnalyticsDisplay = { textScale: 1, pageZoom: 1 };

const MIN_TEXT = 0.85;
const MAX_TEXT = 1.6;
const MIN_ZOOM = 0.75;
const MAX_ZOOM = 2;

export function clampTextScale(value: number): number {
  return Math.min(MAX_TEXT, Math.max(MIN_TEXT, Math.round(value * 100) / 100));
}

export function clampPageZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

export function getStoredAnalyticsDisplay(): AnalyticsDisplay {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (raw && typeof raw.textScale === "number" && typeof raw.pageZoom === "number") {
      return {
        textScale: clampTextScale(raw.textScale),
        pageZoom: clampPageZoom(raw.pageZoom),
      };
    }
  } catch {
    // ignore malformed storage
  }
  return DEFAULT_ANALYTICS_DISPLAY;
}

export function storeAnalyticsDisplay(display: AnalyticsDisplay): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(display));
  } catch {
    // ignore quota / private mode
  }
}

/** Apply text scale and page zoom while Analytics is open. */
export async function applyAnalyticsDisplay(display: AnalyticsDisplay): Promise<void> {
  const root = document.documentElement;
  root.style.setProperty("--tokai-ui-scale", String(display.textScale));
  root.style.fontSize = `${BASE_FONT_PX * display.textScale}px`;

  if (isTauri()) {
    try {
      await getCurrentWebviewWindow().setZoom(display.pageZoom);
    } catch {
      // permission or preview shell
    }
    root.style.removeProperty("zoom");
  } else {
    root.style.zoom = String(display.pageZoom);
  }
}

export function loadAnalyticsDisplay(): AnalyticsDisplay {
  return getStoredAnalyticsDisplay();
}

export async function resetAnalyticsDisplay(): Promise<AnalyticsDisplay> {
  const next = DEFAULT_ANALYTICS_DISPLAY;
  storeAnalyticsDisplay(next);
  await applyAnalyticsDisplay(next);
  return next;
}

/** Hidden shortcuts: Ctrl/Cmd +/-/0 (zoom), F11 (fullscreen). No toolbar UI. */
export function bindAnalyticsDisplayKeys(onChange?: (next: AnalyticsDisplay) => void): () => void {
  const publish = async (next: AnalyticsDisplay) => {
    storeAnalyticsDisplay(next);
    await applyAnalyticsDisplay(next);
    onChange?.(next);
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "F11") {
      e.preventDefault();
      void toggleAnalyticsFullscreen();
      return;
    }
    if (!(e.ctrlKey || e.metaKey)) return;
    const cur = getStoredAnalyticsDisplay();
    if (e.key === "=" || e.key === "+") {
      e.preventDefault();
      void publish({ ...cur, pageZoom: clampPageZoom(cur.pageZoom + 0.1) });
    } else if (e.key === "-" || e.key === "_") {
      e.preventDefault();
      void publish({ ...cur, pageZoom: clampPageZoom(cur.pageZoom - 0.1) });
    } else if (e.key === "0") {
      e.preventDefault();
      void resetAnalyticsDisplay().then((next) => onChange?.(next));
    }
  };

  window.addEventListener("keydown", onKey);
  return () => window.removeEventListener("keydown", onKey);
}
