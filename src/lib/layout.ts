/**
 * Where Tokai opens, and where each Analytics card sits. Both are saved on
 * this computer (localStorage) and read again at every launch.
 */
import { createSignal } from "solid-js";
import type { AnalyticsSection, AnalyticsTab, SourceId } from "./types.ts";

// ---- Start view -----------------------------------------------------------

/** A view Tokai can open on: a panel tab, an Analytics view or another Analytics tab. */
export type StartView = `panel:${SourceId}` | `analytics:${AnalyticsSection}` | Exclude<AnalyticsTab, "analytics">;

export const START_VIEWS: { id: StartView; label: string; group: "Panel" | "Analytics" }[] = [
  { id: "panel:all", label: "All", group: "Panel" },
  { id: "panel:claude", label: "Claude", group: "Panel" },
  { id: "panel:codex", label: "Codex", group: "Panel" },
  { id: "panel:cursor", label: "Cursor", group: "Panel" },
  { id: "panel:opencode", label: "OpenCode", group: "Panel" },
  { id: "panel:agy", label: "Antigravity", group: "Panel" },
  { id: "analytics:usage", label: "Usage", group: "Analytics" },
  { id: "analytics:live", label: "Live", group: "Analytics" },
  { id: "analytics:models", label: "Models", group: "Analytics" },
  { id: "analytics:limits", label: "Limits", group: "Analytics" },
  { id: "checkup", label: "Checkup", group: "Analytics" },
  { id: "sources", label: "Sources", group: "Analytics" },
  { id: "settings", label: "Settings", group: "Analytics" },
];

export const DEFAULT_START_VIEW: StartView = "panel:all";
const START_VIEW_KEY = "tokai.startView";

export function isStartView(value: unknown): value is StartView {
  return START_VIEWS.some((view) => view.id === value);
}

/** What a start view opens: a panel tab, or an Analytics tab and view. */
export function resolveStartView(
  view: StartView,
): { window: "panel"; tab: SourceId } | { window: "analytics"; tab: AnalyticsTab; section: AnalyticsSection } {
  const [kind, part] = view.split(":");
  if (kind === "panel") return { window: "panel", tab: part as SourceId };
  if (kind === "analytics") return { window: "analytics", tab: "analytics", section: part as AnalyticsSection };
  return { window: "analytics", tab: kind as AnalyticsTab, section: "usage" };
}

/** The panel tab to open on: the pinned one, or All when an Analytics view is pinned. */
export function pinnedPanelTab(): SourceId {
  const pinned = resolveStartView(readStartView());
  return pinned.window === "panel" ? pinned.tab : "all";
}

let openOnce: AnalyticsSection | null = null;

/** The next time Analytics opens, show this view once (the panel's "Use … first" line opens Limits). */
export function openAnalyticsOn(section: AnalyticsSection): void {
  openOnce = section;
}

/** The Analytics tab and view to open on: the pinned ones, or Usage when a panel tab is pinned. */
export function pinnedAnalytics(): { tab: AnalyticsTab; section: AnalyticsSection } {
  if (openOnce) {
    const section = openOnce;
    openOnce = null;
    return { tab: "analytics", section };
  }
  const pinned = resolveStartView(readStartView());
  return pinned.window === "analytics" ? pinned : { tab: "analytics", section: "usage" };
}

export function readStartView(): StartView {
  try {
    const stored = localStorage.getItem(START_VIEW_KEY);
    if (isStartView(stored)) return stored;
  } catch {
    // ignore quota / private mode
  }
  return DEFAULT_START_VIEW;
}

const [storedView, setStoredView] = createSignal<StartView | null>(null);

/** The start view, reactive: the sidebar pin and Settings → Layout show the same one. */
export function startView(): StartView {
  return storedView() ?? readStartView();
}

export function storeStartView(view: StartView): void {
  setStoredView(view);
  try {
    localStorage.setItem(START_VIEW_KEY, view);
  } catch {
    // ignore quota / private mode
  }
}

/** What a click on a view's pin saves: that view, or the default when it was the pinned one. */
export function togglePin(current: StartView, view: StartView): StartView {
  return current === view ? DEFAULT_START_VIEW : view;
}

/** Views in sidebar order, with the pinned one first. A start view pins at most one. */
export function pinnedFirst<T extends { id: AnalyticsSection }>(views: readonly T[], pinned: StartView): T[] {
  const first = views.filter((view) => pinned === `analytics:${view.id}`);
  return [...first, ...views.filter((view) => !first.includes(view))];
}

// ---- Card layout ----------------------------------------------------------

export type CardId =
  | "stats"
  | "tokens"
  | "share"
  | "top-models"
  | "heatmap"
  | "limits-now"
  | "burn"
  | "weekly-quota"
  | "active-agents"
  | "agent-peaks"
  | "models"
  | "limits";

/** Full width above the columns, the left and right columns, full width below. */
export type Lane = "top" | "left" | "right" | "bottom";

/** Each Analytics view, lane by lane, in the order its cards show. */
export type Layout = Record<AnalyticsSection, Record<Lane, CardId[]>>;

export const CARD_VIEWS: { id: AnalyticsSection; label: string }[] = [
  { id: "usage", label: "Usage" },
  { id: "live", label: "Live" },
  { id: "models", label: "Models" },
  { id: "limits", label: "Limits" },
];

export const LANES: { id: Lane; label: string }[] = [
  { id: "top", label: "Top, full width" },
  { id: "left", label: "Left column" },
  { id: "right", label: "Right column" },
  { id: "bottom", label: "Bottom, full width" },
];

export const CARD_TITLES: Record<CardId, string> = {
  stats: "Totals",
  tokens: "Tokens by day",
  share: "Share of tokens",
  "top-models": "Top models",
  heatmap: "When you work",
  "limits-now": "Limits now",
  burn: "Burn rate",
  "weekly-quota": "Weekly quota",
  "active-agents": "Active agents",
  "agent-peaks": "Agent peaks",
  models: "Models table",
  limits: "Limits by tool",
};

/** Cards that follow the range picker (Today, 7D, 30D). */
export const RANGE_CARDS: ReadonlySet<CardId> = new Set([
  "stats",
  "tokens",
  "share",
  "top-models",
  "heatmap",
  "models",
]);

const empty = (): Record<Lane, CardId[]> => ({ top: [], left: [], right: [], bottom: [] });

/** The layout Tokai shipped with before cards could move. */
export function defaultLayout(): Layout {
  return {
    usage: { top: ["stats"], left: ["tokens", "share", "top-models", "heatmap"], right: ["limits-now"], bottom: [] },
    live: { top: [], left: ["weekly-quota"], right: ["burn"], bottom: ["active-agents", "agent-peaks"] },
    models: { ...empty(), top: ["models"] },
    limits: { ...empty(), top: ["limits"] },
  };
}

const CARD_IDS = Object.keys(CARD_TITLES) as CardId[];
const isCardId = (value: unknown): value is CardId => CARD_IDS.includes(value as CardId);

export type Placement = { view: AnalyticsSection; lane: Lane; index: number };

export function placementOf(layout: Layout, card: CardId): Placement | null {
  for (const { id: view } of CARD_VIEWS) {
    for (const { id: lane } of LANES) {
      const index = layout[view][lane].indexOf(card);
      if (index >= 0) return { view, lane, index };
    }
  }
  return null;
}

/** The saved cards of one lane, or none when the saved shape is wrong there. */
function savedLane(raw: unknown, view: AnalyticsSection, lane: Lane): unknown[] {
  const lanes = (raw as Record<string, unknown> | null)?.[view] as Record<string, unknown> | undefined;
  const cards = typeof lanes === "object" ? lanes?.[lane] : undefined;
  return Array.isArray(cards) ? cards : [];
}

/**
 * A saved layout made safe to render: unknown views, lanes and cards go,
 * each card shows once, and a card the saved layout lacks (one a later
 * release added) goes back to its default place.
 */
export function sanitizeLayout(raw: unknown): Layout {
  const layout: Layout = { usage: empty(), live: empty(), models: empty(), limits: empty() };
  const seen = new Set<CardId>();
  for (const { id: view } of CARD_VIEWS) {
    for (const { id: lane } of LANES) {
      for (const card of savedLane(raw, view, lane)) {
        if (!isCardId(card) || seen.has(card)) continue;
        seen.add(card);
        layout[view][lane].push(card);
      }
    }
  }
  restoreMissing(layout, seen);
  return layout;
}

/** Put each card the layout lacks back in its default place. */
function restoreMissing(layout: Layout, present: Set<CardId>): void {
  const fallback = defaultLayout();
  for (const card of CARD_IDS) {
    const home = placementOf(fallback, card);
    if (home && !present.has(card)) layout[home.view][home.lane].push(card);
  }
}

/** Move a card to a view and lane, at `index` there (end of the lane when left out). */
export function moveCard(
  layout: Layout,
  card: CardId,
  to: { view: AnalyticsSection; lane: Lane; index?: number },
): Layout {
  const next = sanitizeLayout(layout);
  const from = placementOf(next, card);
  if (from) next[from.view][from.lane].splice(from.index, 1);
  const target = next[to.view][to.lane];
  const index = Math.max(0, Math.min(to.index ?? target.length, target.length));
  target.splice(index, 0, card);
  return next;
}

/**
 * Drop a card on another card: just before it, or just after it with `after`.
 * The card leaves its old place first, so a drop inside one lane lands where it shows.
 */
export function dropCard(layout: Layout, card: CardId, over: CardId, after: boolean): Layout {
  if (card === over) return layout;
  const next = sanitizeLayout(layout);
  const from = placementOf(next, card);
  if (from) next[from.view][from.lane].splice(from.index, 1);
  const at = placementOf(next, over);
  if (!at) return layout;
  next[at.view][at.lane].splice(at.index + (after ? 1 : 0), 0, card);
  return next;
}

const LAYOUT_KEY = "tokai.layout.v1";

export function readLayout(): Layout {
  try {
    return sanitizeLayout(JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? "null"));
  } catch {
    return defaultLayout();
  }
}

export function storeLayout(layout: Layout): void {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
  } catch {
    // ignore quota / private mode
  }
}

// ---- Use first (All tab) ---------------------------------------------------

/** The All tab's "Use … first" line (on), and cards sorted by it (off). */
export type UseFirstPrefs = { hint: boolean; sort: boolean };

const USE_FIRST_KEY = "tokai.useFirst.v1";
const USE_FIRST_DEFAULT: UseFirstPrefs = { hint: true, sort: false };

export function readUseFirst(): UseFirstPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(USE_FIRST_KEY) ?? "null") as Partial<UseFirstPrefs> | null;
    return {
      hint: typeof raw?.hint === "boolean" ? raw.hint : USE_FIRST_DEFAULT.hint,
      sort: typeof raw?.sort === "boolean" ? raw.sort : USE_FIRST_DEFAULT.sort,
    };
  } catch {
    return { ...USE_FIRST_DEFAULT };
  }
}

export function storeUseFirst(prefs: UseFirstPrefs): void {
  try {
    localStorage.setItem(USE_FIRST_KEY, JSON.stringify(prefs));
  } catch {
    // ignore quota / private mode
  }
}
