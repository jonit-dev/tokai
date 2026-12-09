import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { createSignal, onCleanup, onMount } from "solid-js";
import { applyZoom, bindAnalyticsKeys, storedZoom } from "../lib/analyticsDisplay";
import { closePanel, toggleAnalyticsMaximize, watchAnalyticsWindowState } from "../lib/windowMode";
import { BackIcon, CloseIcon } from "./icons";

function MinimizeIcon() {
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2 6.5h8" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" />
    </svg>
  );
}

function MaximizeIcon() {
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true">
      <rect x="2.25" y="2.25" width="7.5" height="7.5" rx="0.5" stroke="currentColor" stroke-width="1.2" fill="none" />
    </svg>
  );
}

function RestoreIcon() {
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true">
      <path d="M4 3.25h5v5H4V3.25Z" stroke="currentColor" stroke-width="1.05" fill="none" stroke-linejoin="round" />
      <path
        d="M3 5.25V8a1 1 0 0 0 1 1h3"
        stroke="currentColor"
        stroke-width="1.05"
        fill="none"
        stroke-linecap="round"
      />
    </svg>
  );
}

/** The top bar's left end: back to the quick panel, where "back" is looked for. */
export function BackToPanel(props: { onClick: () => void }) {
  return (
    <button class="analytics__back" type="button" title="Back to the quick panel" onClick={props.onClick}>
      <BackIcon />
      <span>Panel</span>
    </button>
  );
}

/**
 * The top bar's right end: minimize, maximize and close. Also owns the window's
 * zoom (Ctrl/Cmd +, -, 0) and full screen (F11).
 */
export default function AnalyticsTitlebarButtons() {
  const [maximized, setMaximized] = createSignal(false);

  onMount(() => {
    void applyZoom(storedZoom());
    onCleanup(bindAnalyticsKeys());
    onCleanup(watchAnalyticsWindowState(setMaximized));
  });

  const minimize = () => {
    if (isTauri())
      void getCurrentWindow()
        .minimize()
        .catch(() => undefined);
  };
  const toggleMaximize = () => void toggleAnalyticsMaximize().then(setMaximized);

  return (
    <div class="analytics__caption-buttons" data-no-drag>
      <button type="button" class="analytics__caption-btn" title="Minimize" aria-label="Minimize" onClick={minimize}>
        <MinimizeIcon />
      </button>
      <button
        type="button"
        class="analytics__caption-btn"
        title={maximized() ? "Restore" : "Maximize"}
        aria-label={maximized() ? "Restore" : "Maximize"}
        onClick={toggleMaximize}
      >
        {maximized() ? <RestoreIcon /> : <MaximizeIcon />}
      </button>
      <button
        type="button"
        class="analytics__caption-btn analytics__caption-btn--close"
        title="Close"
        aria-label="Close"
        onClick={() => void closePanel()}
      >
        <CloseIcon />
      </button>
    </div>
  );
}
