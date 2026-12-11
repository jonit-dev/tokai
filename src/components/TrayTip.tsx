import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { applyTheme, getStoredThemeId, getThemeById } from "../lib/theme";
import { type TrayTip as Card, trayRings } from "../lib/trayRings";
import { getUsageSnapshot } from "../lib/usage";
import "../styles/tokens.css";
import "../styles/tray-tip.css";

/** The card's background lets the desktop show through a little, as the tray's own popups do. */
const CARD_OPACITY = 0.9;

/**
 * The tray hover card (`?view=tip`, Windows and macOS): "Tokai: Codex alert"
 * over the hovered tool's status and a colored row per limit. Rust keeps the card the panel sent; this page
 * draws it, then asks to be sized and placed beside the hovered icon. In the
 * browser preview it draws the mock snapshot.
 */
export default function TrayTip() {
  const [card, setCard] = createSignal<Card | null>(null);
  let box: HTMLDivElement | undefined;

  const load = async () => {
    // Every update, so a theme picked after the first hover applies too.
    applyTheme(getThemeById(getStoredThemeId()), { translucent: true, opacity: CARD_OPACITY, readable: false });
    const preview = async () => {
      const rings = trayRings(await getUsageSnapshot(), [], Date.now() / 1000);
      return (rings.find((r) => r.alert) ?? rings[0])?.tip ?? null;
    };
    const next = isTauri() ? await invoke<Card | null>("tray_tip") : await preview();
    setCard(next);
    requestAnimationFrame(() => {
      const size = box?.getBoundingClientRect();
      if (size && isTauri()) {
        void invoke("place_tray_tip", { width: Math.ceil(size.width), height: Math.ceil(size.height) });
      }
    });
  };

  onMount(() => {
    void load();
    if (!isTauri()) return;
    const stop = listen("tray-tip", () => void load());
    onCleanup(() => void stop.then((unlisten) => unlisten()));
  });

  return (
    <Show when={card()}>
      {(c) => (
        <div class="tray-tip" ref={box}>
          <div class="tray-tip__title">
            <span class={`tray-tip__badge is-${c().tone}`} aria-hidden="true">
              {c().alert ? "!" : c().tone === "good" ? "✓" : ""}
            </span>
            <span class="tray-tip__text">{c().title}</span>
          </div>
          <ul class="tray-tip__rows">
            <For each={c().rows}>
              {(row) => (
                <li>
                  <span class={`tray-tip__dot is-${row.tone}`} aria-hidden="true" />
                  <span class="tray-tip__text">{row.text}</span>
                </li>
              )}
            </For>
          </ul>
        </div>
      )}
    </Show>
  );
}
