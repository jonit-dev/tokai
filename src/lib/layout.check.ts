/**
 * Self-check for the start view and the card layout. Run:
 * `node --import tsx src/lib/layout.check.ts`.
 */
import {
  defaultLayout,
  type Layout,
  moveCard,
  nudgeCard,
  placementOf,
  readLayout,
  readStartView,
  resolveStartView,
  sanitizeLayout,
  storeLayout,
  storeStartView,
} from "./layout.ts";

const failures: string[] = [];
const assert = (ok: unknown, msg: string) => void (ok || failures.push(msg));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const allCards = (layout: Layout) => Object.values(layout).flatMap((lanes) => Object.values(lanes).flat());

// A localStorage stand-in for Node.
const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
};

// Start view: default, saved, and garbage.
assert(readStartView() === "panel:all", "no saved start view should open the All tab");
storeStartView("analytics:live");
assert(readStartView() === "analytics:live", "a saved start view is not read back");
store.set("tokai.startView", "panel:nope");
assert(readStartView() === "panel:all", "an unknown saved start view should fall back to All");

assert(same(resolveStartView("panel:codex"), { window: "panel", tab: "codex" }), "panel:codex resolves wrong");
assert(
  same(resolveStartView("analytics:limits"), { window: "analytics", tab: "analytics", section: "limits" }),
  "analytics:limits resolves wrong",
);
assert(
  same(resolveStartView("checkup"), { window: "analytics", tab: "checkup", section: "usage" }),
  "checkup resolves wrong",
);

// The default layout holds every card once.
{
  const cards = allCards(defaultLayout());
  assert(cards.length === new Set(cards).size, "the default layout repeats a card");
  assert(cards.length === 12, `the default layout should hold 12 cards, holds ${cards.length}`);
}

// Move across views, then within a lane.
{
  let layout = moveCard(defaultLayout(), "heatmap", { view: "live", lane: "top", index: 0 });
  assert(same(placementOf(layout, "heatmap"), { view: "live", lane: "top", index: 0 }), "heatmap did not move to Live");
  assert(!layout.usage.left.includes("heatmap"), "heatmap stays in Usage after the move");
  layout = nudgeCard(layout, "share", -1);
  assert(same(layout.usage.left, ["share", "tokens", "top-models"]), `nudge up gave ${layout.usage.left}`);
  layout = nudgeCard(layout, "share", -1);
  assert(layout.usage.left[0] === "share", "nudging the first card up moved it");
  layout = nudgeCard(layout, "top-models", 1);
  assert(layout.usage.left[layout.usage.left.length - 1] === "top-models", "nudging the last card down moved it");
  layout = nudgeCard(layout, "tokens", 1);
  assert(same(layout.usage.left, ["share", "top-models", "tokens"]), `nudge down gave ${layout.usage.left}`);
  const fresh = defaultLayout();
  moveCard(fresh, "stats", { view: "models", lane: "bottom" });
  assert(same(fresh, defaultLayout()), "moveCard changed the layout it was given");
}

// A saved layout is cleaned up: unknown entries go, repeats go, missing cards come back home.
{
  const layout = sanitizeLayout({
    usage: { top: ["stats", "stats", "bogus"], left: "not a list", right: [], bottom: [] },
    live: { top: ["tokens"], left: [], right: [], bottom: [], middle: ["burn"] },
    nowhere: { top: ["models"] },
  });
  assert(same(layout.usage.top, ["stats"]), `repeats or unknown cards survived: ${layout.usage.top}`);
  assert(placementOf(layout, "tokens")?.view === "live", "a moved card went back to its default view");
  assert(placementOf(layout, "burn")?.lane === "right", "a card in an unknown lane did not go back home");
  assert(placementOf(layout, "models")?.view === "models", "a card in an unknown view did not go back home");
  assert(allCards(layout).length === 12, "sanitize lost or added a card");
  assert(same(sanitizeLayout(null), defaultLayout()), "no saved layout should give the default");
  assert(same(sanitizeLayout("garbage"), defaultLayout()), "a garbage layout should give the default");
}

// The layout survives a save and a read (a relaunch).
{
  const layout = moveCard(defaultLayout(), "limits-now", { view: "usage", lane: "top", index: 0 });
  storeLayout(layout);
  assert(same(readLayout(), layout), "the saved layout does not read back the same");
  store.set("tokai.layout.v1", "{not json");
  assert(same(readLayout(), defaultLayout()), "a corrupt saved layout should give the default");
}

if (failures.length) throw new Error(`layout checks failed:\n${failures.join("\n")}`);
console.log("layout checks passed");
