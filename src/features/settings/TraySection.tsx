import { createResource, createSignal, Show } from "solid-js";
import { getTraySettings, setStartAtLogin, setTrayIcon, type TraySettings } from "../../lib/traySettings";
import { isBrowserPreview } from "../../lib/usage";

const MAC = /Mac/i.test(navigator.userAgent);
const PLACE = MAC ? "menu bar" : "tray";

/**
 * Settings → Tray and startup: the tray / menu-bar icon (issue #41) and Start
 * at login, which used to live only in the tray menu.
 */
export default function TraySection() {
  const [loaded] = createResource(getTraySettings);
  const [override, setOverride] = createSignal<TraySettings | null>(null);
  const [note, setNote] = createSignal("");
  const s = () => override() ?? loaded();

  async function change(run: () => Promise<TraySettings>) {
    try {
      setNote("");
      setOverride(await run());
    } catch (err) {
      setNote(`Could not change it: ${String(err)}`);
    }
  }

  const iconHint = () => {
    const now = s();
    if (!now?.showIcon) {
      return `Off: no ${PLACE} icon. Clicking away minimizes the panel, the X quits, and the shortcut still opens it.`;
    }
    if (!now.trayAvailable) {
      return "This desktop has no tray right now (on GNOME, turn on the AppIndicator extension). Until then Tokai minimizes instead.";
    }
    return `Clicking away or the X hides Tokai to its ${PLACE} icon.`;
  };

  const toggle = (id: string, label: string, hint: () => string, on: () => boolean, flip: () => void) => (
    <div class="setting">
      <div class="setting__text">
        <span class="setting__label" id={id}>
          {label}
        </span>
        <span class="setting__hint">{hint()}</span>
      </div>
      <button
        type="button"
        role="switch"
        class={`switch${on() ? " is-on" : ""}`}
        aria-checked={on()}
        aria-labelledby={id}
        disabled={!s() || isBrowserPreview}
        onClick={flip}
      >
        <span class="switch__knob" />
      </button>
    </div>
  );

  return (
    <section class="card settings-section">
      <h2 class="card__title">Tray and startup</h2>
      {toggle(
        "tray-icon",
        `Show Tokai in the ${PLACE}`,
        iconHint,
        () => s()?.showIcon ?? true,
        () => void change(() => setTrayIcon(!(s()?.showIcon ?? true))),
      )}
      {toggle(
        "start-at-login",
        "Start at login",
        () =>
          s()?.showIcon && s()?.trayAvailable
            ? `Starts quietly in the ${PLACE} when you log in.`
            : "Opens the panel when you log in.",
        () => s()?.startAtLogin ?? false,
        () => void change(() => setStartAtLogin(!(s()?.startAtLogin ?? false))),
      )}
      <Show when={note()}>
        <p class="setting__hint" role="status">
          {note()}
        </p>
      </Show>
    </section>
  );
}
