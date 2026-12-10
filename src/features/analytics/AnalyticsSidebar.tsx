import { For } from "solid-js";
import { PinIcon } from "../../components/icons";
import { SOURCE_ORDER } from "../../lib/history";
import { DEFAULT_START_VIEW, type StartView, startView, storeStartView } from "../../lib/layout";
import { TOOL_NAMES } from "../../lib/sessions";
import type { AnalyticsSection, SourceId } from "../../lib/types";

const VIEWS: [AnalyticsSection, string][] = [
  ["usage", "Usage"],
  ["live", "Live"],
  ["models", "Models"],
  ["limits", "Limits"],
];

/**
 * The Sources filter and the Views of the Analytics tab. On Checkup, Sources
 * and Settings nothing is marked, and a click goes to that Analytics view.
 * Hovering a view shows a pin: the pinned view moves to the top of the list
 * and is the one Tokai opens on.
 * In layout edit mode, a card dropped on a view moves there (`data-view`).
 */
export default function AnalyticsSidebar(props: {
  source: SourceId;
  section: AnalyticsSection;
  /** The Analytics tab is open, so the current source and view are marked. */
  active: boolean;
  onSource: (id: SourceId) => void;
  onSection: (id: AnalyticsSection) => void;
}) {
  const mark = (on: boolean) => `side__btn${props.active && on ? " is-active" : ""}`;
  const pinned = startView;
  const togglePin = (view: StartView) => storeStartView(pinned() === view ? DEFAULT_START_VIEW : view);
  /** The pinned view first, the others in their usual order. Only one view is pinned at a time. */
  const views = () => {
    const first = VIEWS.filter(([id]) => pinned() === `analytics:${id}`);
    return [...first, ...VIEWS.filter((view) => !first.includes(view))];
  };
  return (
    <aside class="analytics__sidebar">
      <div>
        <div class="side__group-label">Sources</div>
        <For each={["all", ...SOURCE_ORDER] as SourceId[]}>
          {(id) => (
            <button class={mark(props.source === id)} type="button" onClick={() => props.onSource(id)}>
              <span class={`side__dot ${id}`} />
              {id === "all" ? "All Sources" : TOOL_NAMES[id as Exclude<SourceId, "all">]}
            </button>
          )}
        </For>
      </div>

      <div>
        <div class="side__group-label">Views</div>
        <For each={views()}>
          {([id, label]) => {
            const view: StartView = `analytics:${id}`;
            return (
              <div class={`side__row${pinned() === view ? " is-pinned" : ""}`} data-view={id}>
                <button class={mark(props.section === id)} type="button" onClick={() => props.onSection(id)}>
                  {label}
                </button>
                <button
                  class="side__pin"
                  type="button"
                  aria-pressed={pinned() === view}
                  aria-label={pinned() === view ? `Unpin ${label}` : `Pin ${label}`}
                  title={pinned() === view ? "Tokai opens on this view. Click to unpin." : "Open Tokai on this view"}
                  onClick={() => togglePin(view)}
                >
                  <PinIcon />
                </button>
              </div>
            );
          }}
        </For>
      </div>
    </aside>
  );
}
