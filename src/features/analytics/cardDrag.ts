/**
 * Drag a card in layout edit mode. Pointer events, not HTML5 drag and drop:
 * Tauri's file-drop handler eats HTML5 drags on Windows.
 *
 * The card follows the pointer, and the other cards move out of its way as
 * it passes them (the layout changes live). Release saves; Escape puts the
 * layout back as it was. Dropping on a view in the sidebar moves the card
 * to that view.
 */
import { type CardId, dropCard, type Lane, type Layout, moveCard, placementOf } from "../../lib/layout";
import type { AnalyticsSection } from "../../lib/types";

export type CardDragHost = {
  layout: () => Layout;
  /** Show a layout while the card moves (not saved). */
  preview: (next: Layout) => void;
  /** Save the layout the drag ended on. */
  commit: (next: Layout) => void;
};

const EDGE = 48;
const SCROLL_STEP = 14;

/** Ends the drag in progress, so a second one never runs beside it. */
let cancelActive: (() => void) | null = null;

export function startCardDrag(event: PointerEvent, card: CardId, host: CardDragHost): void {
  if (event.button !== 0) return;
  cancelActive?.();
  let item = event.currentTarget as HTMLElement;
  const scroller = item.closest<HTMLElement>(".analytics__main");
  const before = host.layout();
  const rect = item.getBoundingClientRect();
  const grab = { x: event.clientX - rect.left, y: event.clientY - rect.top };
  let pointer = { x: event.clientX, y: event.clientY };
  let viewTarget: HTMLElement | null = null;
  event.preventDefault();
  capture(event.pointerId, true);
  item.classList.add("is-dragging");
  document.body.classList.add("is-card-dragging");

  function markView(next: HTMLElement | null) {
    viewTarget?.classList.remove("is-drop-target");
    viewTarget = next;
    viewTarget?.classList.add("is-drop-target");
  }

  /** Move the card to where the pointer is, if that is a new place. */
  function place() {
    const under = document.elementFromPoint(pointer.x, pointer.y);
    markView(under?.closest<HTMLElement>("[data-view]") ?? null);
    const next = target(under, card, host.layout(), pointer.y);
    if (next && JSON.stringify(next) !== JSON.stringify(host.layout())) host.preview(next);
    item = follow(item, card, pointer, grab);
  }

  const onMove = (e: PointerEvent) => {
    // The button came up where no pointerup reached us: treat it as the drop.
    if (e.pointerType === "mouse" && (e.buttons & 1) === 0) return end(true);
    pointer = { x: e.clientX, y: e.clientY };
    place();
  };

  const scroll = autoScroll(scroller, () => pointer.y, place);

  let done = false;
  function end(keep: boolean) {
    if (done) return;
    done = true;
    cancelActive = null;
    capture(event.pointerId, false);
    window.clearInterval(scroll);
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("blur", onCancel);
    item.classList.remove("is-dragging");
    item.style.transform = "";
    document.body.classList.remove("is-card-dragging");
    const view = viewTarget?.dataset.view as AnalyticsSection | undefined;
    markView(null);
    if (!keep) return host.preview(before);
    let next = host.layout();
    const at = placementOf(next, card);
    // Dropped on a view in the sidebar: the card goes to the end of the same lane there.
    if (view && at && at.view !== view) next = moveCard(next, card, { view, lane: at.lane });
    host.commit(next);
  }
  const onUp = () => end(true);
  const onCancel = () => end(false);
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.stopImmediatePropagation();
    end(false);
  };

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
  window.addEventListener("keydown", onKey, true);
  // Alt+Tab or a lost focus mid-drag puts the layout back.
  window.addEventListener("blur", onCancel);
  cancelActive = () => end(false);
}

/** Keep the card under the pointer wherever the layout put it; returns the card's element now. */
function follow(
  el: HTMLElement,
  card: CardId,
  pointer: { x: number; y: number },
  grab: { x: number; y: number },
): HTMLElement {
  let item = el;
  // A card that changes lanes is a new element: carry the drag look over to it.
  if (!item.isConnected) {
    item = document.querySelector<HTMLElement>(`[data-card="${card}"]`) ?? item;
    item.classList.add("is-dragging");
  }
  item.style.transform = "";
  const home = item.getBoundingClientRect();
  // A wide card in a narrow column: keep the pointer on the card.
  const gx = Math.min(grab.x, Math.max(0, home.width - 12));
  item.style.transform = `translate(${pointer.x - gx - home.left}px, ${pointer.y - grab.y - home.top}px)`;
  return item;
}

/** Near the top or bottom edge, scroll the view, also while the pointer rests there. */
function autoScroll(scroller: HTMLElement | null, y: () => number, moved: () => void): number {
  return window.setInterval(() => {
    if (!scroller) return;
    const box = scroller.getBoundingClientRect();
    const step = y() < box.top + EDGE ? -SCROLL_STEP : y() > box.bottom - EDGE ? SCROLL_STEP : 0;
    if (!step) return;
    const top = scroller.scrollTop;
    scroller.scrollTop += step;
    if (scroller.scrollTop !== top) moved();
  }, 16);
}

/** Capture the pointer on the page, so the release reaches us even outside the window. */
function capture(pointerId: number, on: boolean): void {
  try {
    if (on) document.documentElement.setPointerCapture(pointerId);
    else document.documentElement.releasePointerCapture(pointerId);
  } catch {
    // A pointer that is gone: the button check in onMove ends the drag.
  }
}

/**
 * The layout with the card where the pointer points: before or after the card
 * under it (by its middle), or at the end of an empty lane or of a lane it is
 * not in yet. Anywhere else, nothing changes.
 */
function target(under: Element | null, card: CardId, layout: Layout, y: number): Layout | null {
  const over = under?.closest<HTMLElement>("[data-card]");
  if (over && over.dataset.card !== card) {
    const box = over.getBoundingClientRect();
    return dropCard(layout, card, over.dataset.card as CardId, y > box.top + box.height / 2);
  }
  const laneEl = under?.closest<HTMLElement>("[data-lane]");
  const view = laneEl?.closest<HTMLElement>("[data-board]")?.dataset.board as AnalyticsSection | undefined;
  if (!laneEl || !view) return null;
  const lane = laneEl.dataset.lane as Lane;
  if (layout[view][lane].includes(card)) return null;
  return moveCard(layout, card, { view, lane });
}
