import { createSignal } from "solid-js";
import { readUseFirst, storeUseFirst, type UseFirstPrefs } from "../../lib/layout";

/** Settings → Layout: the All tab's "Use … first" line, and whether its cards follow it. */
export default function UseFirstSettings() {
  const [prefs, setPrefs] = createSignal<UseFirstPrefs>(readUseFirst());
  const flip = (key: keyof UseFirstPrefs) => {
    const next = { ...prefs(), [key]: !prefs()[key] };
    setPrefs(next);
    storeUseFirst(next);
  };
  const toggle = (key: keyof UseFirstPrefs, label: string, hint: string, disabled = false) => (
    <div class="setting">
      <div class="setting__text">
        <span class="setting__label" id={`use-first-${key}`}>
          {label}
        </span>
        <span class="setting__hint">{hint}</span>
      </div>
      <button
        type="button"
        role="switch"
        class={`switch${prefs()[key] ? " is-on" : ""}`}
        aria-checked={prefs()[key]}
        aria-labelledby={`use-first-${key}`}
        disabled={disabled}
        onClick={() => flip(key)}
      >
        <span class="switch__knob" />
      </button>
    </div>
  );
  return (
    <>
      {toggle(
        "hint",
        "Suggest which tool to use first",
        "On the All tab: the tool whose limit resets soonest with room left, so it does not go unused.",
      )}
      {toggle(
        "sort",
        "Sort All by that order",
        "Put the tool to use first at the top of the All tab. Tabs keep their order.",
        !prefs().hint,
      )}
    </>
  );
}
