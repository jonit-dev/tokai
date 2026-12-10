/**
 * Self-check for the panel tab kept across Analytics. Run:
 * `node --import tsx src/lib/panelTab.check.ts`.
 */
import { storeStartView } from "./layout.ts";
import { panelTabSignal } from "./panelTab.ts";

const failures: string[] = [];
const assert = (ok: unknown, msg: string) => void (ok || failures.push(msg));

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
};

// The first mount opens on Open on.
storeStartView("panel:codex");
const [first, setFirst] = panelTabSignal();
assert(first() === "codex", `the first mount opened ${first()}, not Open on`);

// The user picks Claude, goes to Analytics and pins a view: back on the panel, Claude stays.
setFirst("claude");
storeStartView("analytics:live");
const [back] = panelTabSignal();
assert(back() === "claude", `back from Analytics the panel opened ${back()}`);

// Unpinning (Open on changes again) does not move the panel either.
storeStartView("panel:all");
assert(panelTabSignal()[0]() === "claude", "an unpin moved the panel tab");

if (failures.length) throw new Error(`panelTab checks failed:\n${failures.join("\n")}`);
console.log("panelTab checks passed");
