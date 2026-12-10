import { For } from "solid-js";
import { START_VIEWS, type StartView, startView, storeStartView } from "../../lib/layout";
import UseFirstSettings from "./UseFirstSettings";

/**
 * Settings → Layout: the view Tokai opens on and the All tab's order. The
 * quick ways are a view's pin in the Analytics sidebar and Edit layout above
 * the cards; this keeps the panel tabs, which have no pin.
 */
export default function LayoutSection() {
  return (
    <section class="card settings-section">
      <h2 class="card__title">Layout</h2>
      <div class="setting">
        <div class="setting__text">
          <label class="setting__label" for="start-view">
            Open on
          </label>
          <span class="setting__hint">
            The view Tokai shows when it starts. You can also pin a view in the Analytics sidebar.
          </span>
        </div>
        <select
          id="start-view"
          class="theme-picker__select layout__select"
          value={startView()}
          onChange={(e) => storeStartView(e.currentTarget.value as StartView)}
        >
          <For each={["Panel", "Analytics"] as const}>
            {(group) => (
              <optgroup label={group}>
                <For each={START_VIEWS.filter((view) => view.group === group)}>
                  {(view) => <option value={view.id}>{view.label}</option>}
                </For>
              </optgroup>
            )}
          </For>
        </select>
      </div>

      <UseFirstSettings />
    </section>
  );
}
