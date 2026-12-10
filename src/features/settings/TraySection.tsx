import { For, Show } from "solid-js";
import { storeTrayPrefs, trayPrefs } from "../../lib/trayIcons";

const TOOLS = [
  { id: "claude", label: "Claude" },
  { id: "codex", label: "Codex" },
  { id: "cursor", label: "Cursor" },
  { id: "opencode", label: "OpenCode" },
  { id: "agy", label: "Antigravity" },
];

/** Settings → Tray: one Tokai icon, or a usage ring per tool, and which tools get one. */
export default function TraySection() {
  const switchRow = (id: string, label: string, hint: string, on: () => boolean, flip: () => void) => (
    <div class="setting">
      <div class="setting__text">
        <span class="setting__label" id={id}>
          {label}
        </span>
        <span class="setting__hint">{hint}</span>
      </div>
      <button
        type="button"
        role="switch"
        class={`switch${on() ? " is-on" : ""}`}
        aria-checked={on()}
        aria-labelledby={id}
        onClick={flip}
      >
        <span class="switch__knob" />
      </button>
    </div>
  );
  return (
    <section class="card settings-section">
      <h2 class="card__title">Tray</h2>
      {switchRow(
        "tray-rings",
        "A ring per tool",
        "Each tool gets its own tray icon: its weekly (or monthly) use as a ring, a white dent where today's even share ends, and a red ! past it. Hover, or open the icon's menu on Linux, for the details. Off: one Tokai icon.",
        () => trayPrefs().rings,
        () => storeTrayPrefs({ ...trayPrefs(), rings: !trayPrefs().rings }),
      )}
      <Show when={trayPrefs().rings}>
        <For each={TOOLS}>
          {(tool) => {
            const shown = () => !trayPrefs().hidden.includes(tool.id);
            const flip = () => {
              const { hidden } = trayPrefs();
              storeTrayPrefs({
                ...trayPrefs(),
                hidden: shown() ? [...hidden, tool.id] : hidden.filter((id) => id !== tool.id),
              });
            };
            return switchRow(`tray-${tool.id}`, tool.label, "Shown when this tool is set up.", shown, flip);
          }}
        </For>
      </Show>
    </section>
  );
}
