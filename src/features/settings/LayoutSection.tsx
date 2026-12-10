import { For } from "solid-js";
import {
  CARD_TITLES,
  CARD_VIEWS,
  type CardId,
  defaultLayout,
  LANES,
  type Lane,
  type Layout,
  moveCard,
  nudgeCard,
  START_VIEWS,
  type StartView,
  startView,
  storeStartView,
} from "../../lib/layout";
import type { AnalyticsSection } from "../../lib/types";
import UseFirstSettings from "./UseFirstSettings";

/**
 * Settings → Layout: the view Tokai opens on, the All tab's order, and where
 * each Analytics card sits. The quick ways are a view's pin in the Analytics
 * sidebar and Edit layout above the cards; this list also works from the
 * keyboard, and Open on also offers the panel tabs.
 */
export default function LayoutSection(props: { layout: Layout; onLayoutChange: (next: Layout) => void }) {
  /** Every card, view by view and lane by lane, as it shows. */
  const rows = () =>
    CARD_VIEWS.flatMap(({ id: view }) =>
      LANES.flatMap(({ id: lane }) =>
        props.layout[view][lane].map((card, index, lane_) => ({
          card,
          view,
          lane,
          first: index === 0,
          last: index === lane_.length - 1,
        })),
      ),
    );
  const move = (card: CardId, view: AnalyticsSection, lane: Lane) =>
    props.onLayoutChange(moveCard(props.layout, card, { view, lane }));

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

      <div class="setting setting--divided">
        <div class="setting__text">
          <span class="setting__label">Analytics cards</span>
          <span class="setting__hint">
            Put each card in any view, above, beside or below the others. Edit layout in Analytics does the same by
            dragging.
          </span>
        </div>
        <button
          type="button"
          class="layout__reset"
          onClick={() => props.onLayoutChange(defaultLayout())}
          title="Put every card back where Tokai first had it"
        >
          Reset
        </button>
      </div>
      <ul class="layout__cards">
        <For each={rows()}>
          {(row) => (
            <li class="layout__card" data-card={row.card}>
              <span class="layout__name">{CARD_TITLES[row.card]}</span>
              <select
                class="theme-picker__select layout__select"
                aria-label={`${CARD_TITLES[row.card]} view`}
                value={row.view}
                onChange={(e) => move(row.card, e.currentTarget.value as AnalyticsSection, row.lane)}
              >
                <For each={CARD_VIEWS}>{(view) => <option value={view.id}>{view.label}</option>}</For>
              </select>
              <select
                class="theme-picker__select layout__select"
                aria-label={`${CARD_TITLES[row.card]} place`}
                value={row.lane}
                onChange={(e) => move(row.card, row.view, e.currentTarget.value as Lane)}
              >
                <For each={LANES}>{(lane) => <option value={lane.id}>{lane.label}</option>}</For>
              </select>
              <button
                type="button"
                class="layout__nudge"
                aria-label={`Move ${CARD_TITLES[row.card]} up`}
                disabled={row.first}
                onClick={() => props.onLayoutChange(nudgeCard(props.layout, row.card, -1))}
              >
                ↑
              </button>
              <button
                type="button"
                class="layout__nudge"
                aria-label={`Move ${CARD_TITLES[row.card]} down`}
                disabled={row.last}
                onClick={() => props.onLayoutChange(nudgeCard(props.layout, row.card, 1))}
              >
                ↓
              </button>
            </li>
          )}
        </For>
      </ul>
    </section>
  );
}
