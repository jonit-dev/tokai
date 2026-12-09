import { invoke, isTauri } from "@tauri-apps/api/core";
import { LogicalSize } from "@tauri-apps/api/dpi";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { getCurrentWindow } from "@tauri-apps/api/window";

async function call(cmd: string, args?: Record<string, unknown>): Promise<void> {
  try {
    await invoke(cmd, args);
  } catch {
    // browser / non-tauri preview
  }
}

/** Compact panel geometry only (caller may already be visible). */
export async function enterPanelMode(): Promise<void> {
  await teardownAnalyticsWindow();
  await call("enter_panel_mode");
  await call("show_panel");
}

/** Analytics window: larger size, centered on the main monitor. */
export async function enterAnalyticsMode(): Promise<void> {
  await call("enter_analytics_mode");
  await prepareAnalyticsWindow();
}

const ANALYTICS_MIN = new LogicalSize(720, 480);

function syncAnalyticsChromeClass(): void {
  const root = document.documentElement;
  root.classList.add("tokai-analytics-mode");
}

/** Wider resize limits and taskbar-friendly chrome for Analytics. */
export async function prepareAnalyticsWindow(): Promise<void> {
  syncAnalyticsChromeClass();
  if (!isTauri()) return;
  try {
    const win = getCurrentWebviewWindow();
    await win.setMinSize(ANALYTICS_MIN);
    await win.setMaxSize(null);
  } catch {
    // browser / missing permission
  }
}

/** Leave maximize/fullscreen and drop Analytics-only window limits. */
export async function teardownAnalyticsWindow(): Promise<void> {
  const root = document.documentElement;
  root.classList.remove("tokai-analytics-mode", "tokai-analytics-maximized", "tokai-analytics-fullscreen");
  root.style.removeProperty("zoom");
  if (!isTauri()) return;
  try {
    const win = getCurrentWebviewWindow();
    if (await win.isFullscreen()) await win.setFullscreen(false);
    if (await win.isMaximized()) await win.unmaximize();
    await win.setMinSize(null);
    await win.setMaxSize(null);
    await win.setZoom(1);
  } catch {
    // browser preview
  }
}

export async function toggleAnalyticsMaximize(): Promise<boolean> {
  if (!isTauri()) {
    document.documentElement.classList.toggle("tokai-analytics-maximized");
    return document.documentElement.classList.contains("tokai-analytics-maximized");
  }
  const win = getCurrentWebviewWindow();
  await win.toggleMaximize();
  const maximized = await win.isMaximized();
  document.documentElement.classList.toggle("tokai-analytics-maximized", maximized);
  document.documentElement.classList.toggle("tokai-analytics-fullscreen", false);
  return maximized;
}

export async function toggleAnalyticsFullscreen(): Promise<boolean> {
  if (!isTauri()) {
    document.documentElement.classList.toggle("tokai-analytics-fullscreen");
    const on = document.documentElement.classList.contains("tokai-analytics-fullscreen");
    document.documentElement.classList.toggle("tokai-analytics-maximized", on);
    return on;
  }
  const win = getCurrentWebviewWindow();
  const next = !(await win.isFullscreen());
  await win.setFullscreen(next);
  document.documentElement.classList.toggle("tokai-analytics-fullscreen", next);
  document.documentElement.classList.toggle("tokai-analytics-maximized", next);
  return next;
}

/** Keep CSS in sync when the user maximizes from the OS chrome (if shown). */
export function watchAnalyticsWindowState(onChange?: () => void): () => void {
  if (!isTauri()) return () => undefined;
  let alive = true;
  const win = getCurrentWebviewWindow();
  const sync = async () => {
    if (!alive) return;
    try {
      const [maximized, fullscreen] = await Promise.all([win.isMaximized(), win.isFullscreen()]);
      document.documentElement.classList.toggle("tokai-analytics-maximized", maximized || fullscreen);
      document.documentElement.classList.toggle("tokai-analytics-fullscreen", fullscreen);
      onChange?.();
    } catch {
      // ignore
    }
  };
  const stops: Promise<() => void>[] = [win.onResized(() => void sync()), win.onMoved(() => void sync())];
  void sync();
  return () => {
    alive = false;
    stops.forEach((p) => void p.then((stop) => stop()));
  };
}

/**
 * Run `action` now if the window shows, else when it first gets focus. A
 * login start waits hidden in the tray, and must not pop a window up.
 */
export function whenShown(action: () => unknown): void {
  const win = getCurrentWindow();
  void win
    .isVisible()
    .catch(() => true)
    .then(async (visible) => {
      if (visible) return void action();
      const stop = await win.onFocusChanged(({ payload: focused }) => {
        if (!focused) return;
        stop();
        action();
      });
    });
}

/** The panel's X: hides to the tray when there is one, otherwise quits. */
export async function closePanel(): Promise<void> {
  await call("close_panel");
}

/** Whether dismissing the panel hides it to a tray icon (false in the browser preview). */
export async function getTrayMode(): Promise<boolean> {
  try {
    return await invoke<boolean>("tray_mode");
  } catch {
    return false;
  }
}

/** The tray tooltip and its warning dot. */
export async function setTrayStatus(tooltip: string, warn: boolean): Promise<void> {
  await call("set_tray_status", { tooltip, warn });
}

/** Grow/shrink the panel window to match content, then re-snap bottom-right. */
export async function fitPanelHeight(contentHeight: number): Promise<void> {
  const height = Math.ceil(contentHeight);
  if (!(height > 0)) return;
  await call("fit_panel_height", { height });
}

/** Pin keeps the panel always-on-top; unpin auto-hides when focus moves elsewhere. */
export async function setPanelPinned(pinned: boolean): Promise<void> {
  await call("set_panel_pinned", { pinned });
}

/** Linux: cut the window to the panel's rounded rectangle (CSS pixels). */
export async function setPanelShape(rect: {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
}): Promise<void> {
  await call("set_panel_shape", rect);
}

/**
 * Mouse-down handler for a bar that moves the window (the panel header, the
 * Analytics top bar). The drag starts only once the pointer moves: a plain
 * click must not start a window-manager move, which can take focus away and
 * fold an unpinned panel. Controls inside the bar keep their clicks.
 */
export function dragFromBar(e: MouseEvent): void {
  const target = e.target as HTMLElement;
  if (target.closest("button, a, input, textarea, select, [data-no-drag]")) return;
  if (e.button !== 0) return;
  const startX = e.screenX;
  const startY = e.screenY;
  const stop = () => {
    window.removeEventListener("mousemove", onMove);
    window.removeEventListener("mouseup", stop);
  };
  const onMove = (move: MouseEvent) => {
    if ((move.buttons & 1) === 0) return stop();
    if (Math.hypot(move.screenX - startX, move.screenY - startY) < 4) return;
    stop();
    void startWindowDrag();
  };
  window.addEventListener("mousemove", onMove);
  window.addEventListener("mouseup", stop);
}

/** Start a native window drag from the panel surface. */
export async function startWindowDrag(): Promise<void> {
  try {
    await call("cancel_panel_snap");
    await getCurrentWindow().startDragging();
  } catch {
    // browser / non-tauri preview
  }
}
