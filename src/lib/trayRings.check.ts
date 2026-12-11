/**
 * Self-check for the per-tool tray rings: daily budget, alert badge, hover text.
 * Run: `node src/lib/trayRings.check.ts` (Node 22.18+ strips the types).
 */

import { dayBudget, trayRing, trayRings } from "./trayRings.ts";
import type { ProviderUsage, UsageLimit, UsageSnapshot } from "./types.ts";

const failures: string[] = [];
function assert(ok: unknown, msg: string) {
  if (!ok) failures.push(msg);
}

const DAY = 86_400;
const WEEK = 7 * DAY;
// Local noon, so "end of today" is 12 hours away in any timezone.
const noon = new Date(2026, 11, 10, 12, 0, 0).getTime() / 1000;
const midnight = noon + DAY / 2;

/** A limit whose window started `daysIn` days before tonight's midnight. */
function limit(label: string, used: number, daysIn: number, windowSecs = WEEK): UsageLimit {
  const start = midnight - daysIn * DAY;
  return { label, usedPercent: used, resetsIn: "4d 12h", resetsAt: start + windowSecs, windowSecs };
}

function tool(source: ProviderUsage["source"], name: string, limits: UsageLimit[]): ProviderUsage {
  return { id: source, name, symbol: "", plan: "", source, limits, confidence: "high", status: "connected" };
}

// Day 3 of 7 ends at 3/7 = 43%: the dent.
assert(dayBudget(limit("Weekly", 10, 3), noon) === 43, "day 3 of a week allows 43%");
assert(dayBudget(limit("Weekly", 10, 7), noon) === 100, "the last day allows everything");
assert(dayBudget(limit("5-hour", 10, 0.1, 5 * 3600), noon) === null, "a 5-hour window has no daily budget");

// Under budget: green, no badge; the weekly limit drives the ring even when the 5-hour is fuller.
{
  const r = trayRing(tool("claude", "Claude", [limit("5-hour", 70, 0.1, 5 * 3600), limit("Weekly", 30, 3)]), noon);
  assert(r?.used === 30 && r.budget === 43 && !r.alert, `under budget: ${JSON.stringify(r)}`);
  assert(r?.tone === "good" && r.summary === "on budget (Weekly 30%, today's budget 43%)", `summary: ${r?.summary}`);
  assert(r?.lines[0] === "🟢 Claude: on budget (Weekly 30%, today's budget 43%)", `first menu line: ${r?.lines[0]}`);
  assert(r?.lines[1] === "Weekly 30% · today's budget 43% · resets in 4d 12h", `head line: ${r?.lines[1]}`);
  assert(r?.lines[2] === "5-hour 70%", `other limits follow: ${r?.lines[2]}`);
}

// The ring's color is the panel bar's: green under 50%, amber from 50%, red from 80%. Late in
// the window (day 7: pace 93%) no pace rule is in play, so only the level decides.
{
  const toneAt = (used: number) => trayRing(tool("codex", "Codex", [limit("Weekly limit", used, 7)]), noon)?.tone;
  assert(toneAt(49) === "good" && toneAt(50) === "warn", `amber starts at 50%: ${toneAt(49)}, ${toneAt(50)}`);
  assert(toneAt(79) === "warn" && toneAt(80) === "bad", `red starts at 80%: ${toneAt(79)}, ${toneAt(80)}`);
  assert(!trayRing(tool("codex", "Codex", [limit("Weekly limit", 90, 7)]), noon)?.alert, "90% is red, not blocked");
}

// Above the even pace now (noon of day 3: 36%) but under today's budget (43%): amber below 50%, no badge.
{
  const r = trayRing(tool("agy", "Antigravity", [limit("Gemini weekly", 40, 3)]), noon);
  assert(r?.tone === "warn" && !r.alert, `above pace: ${JSON.stringify(r)}`);
  assert(
    r?.summary === "above pace (Gemini weekly 40%, pace now 36%, today's budget 43%)",
    `above pace summary: ${r?.summary}`,
  );
  assert(r?.tip.rows[0].tone === "warn", `above pace card row: ${JSON.stringify(r?.tip.rows[0])}`);
  assert(r?.tip.text.startsWith("⚠️ Tokai: Antigravity\n🟡 Above pace"), `above pace text: ${r?.tip.text}`);
}

// Over today's budget: amber and said in words. The tool still works, so no badge.
{
  const r = trayRing(tool("codex", "Codex", [limit("Weekly limit", 60, 3)]), noon);
  assert(r?.tone === "warn" && !r.alert, `over budget: ${JSON.stringify(r)}`);
  assert(r?.summary === "over today's budget (Weekly limit 60%, today's budget 43%)", `over summary: ${r?.summary}`);
  // Ahead of pace at 30% on day 1 (budget 14%): amber, where the level alone would be green.
  const early = trayRing(tool("codex", "Codex", [limit("Weekly limit", 30, 1)]), noon);
  assert(early?.tone === "warn" && !early.alert, `early and ahead: ${JSON.stringify(early)}`);
}

// A spent whole-tool limit blocks the tool: red, the badge, and when it comes back.
{
  const five = { ...limit("5-hour", 100, 0.1, 5 * 3600), resetsAt: noon + 2 * 3600 + 600 };
  const r = trayRing(tool("claude", "Claude", [five, limit("Weekly", 20, 3)]), noon);
  assert(r?.alert && r.tone === "bad", `blocked: ${JSON.stringify(r)}`);
  assert(r?.summary === "5-hour reached, back in 2h 10m", `spent limit: ${r?.summary}`);
  assert(r?.tip.title === "Tokai: Claude alert" && r.tip.alert, `blocked card: ${r?.tip.title}`);
  // The main limit spent blocks it too.
  const main = trayRing(tool("codex", "Codex", [limit("Weekly limit", 100, 3)]), noon);
  assert(main?.alert && main.tone === "bad", `main limit spent: ${JSON.stringify(main)}`);
  // A tool with only a session window, spent.
  const only = trayRing(tool("opencode", "OpenCode", [five]), noon);
  assert(only?.alert, `only a session limit, spent: ${JSON.stringify(only)}`);
}

// A full side pool is a caveat, never a block: no badge, and the ring keeps its limit's color.
{
  const side = trayRing(tool("claude", "Claude", [limit("Weekly", 20, 3), limit("Fable weekly", 100, 3)]), noon);
  assert(side && !side.alert && side.tone === "good", `side pool: ${JSON.stringify(side)}`);
  assert(
    side?.tip.rows.some((row) => row.tone === "bad" && row.text.startsWith("Fable weekly 100%")),
    "its row is red",
  );
  // Cursor: one monthly pool full, the other nearly empty. The ring shows the full one in red, with no badge.
  const month = 30 * DAY;
  const cursor = trayRing(
    tool("cursor", "Cursor", [limit("Cursor models", 3, 19, month), limit("Other models", 100, 19, month)]),
    noon,
  );
  assert(cursor?.used === 100 && cursor.tone === "bad" && !cursor.alert, `cursor: ${JSON.stringify(cursor)}`);
}

// Each ring has its own card: its status, then its limits, main one first, each with its bar's dot.
{
  const ok = trayRing(tool("claude", "Claude", [limit("5-hour", 85, 0.1, 5 * 3600), limit("Weekly", 10, 3)]), noon);
  const over = trayRing(tool("codex", "Codex", [limit("Weekly limit", 60, 3)]), noon);
  if (!ok || !over) throw new Error("rings expected");
  assert(over.tip.title === "Tokai: Codex" && !over.tip.alert, `calm title: ${over.tip.title}`);
  assert(ok.tip.title === "Tokai: Claude" && !ok.tip.alert, `calm card: ${ok.tip.title}`);
  assert(
    over.tip.text ===
      "⚠️ Tokai: Codex\n🟡 Over today's budget (Weekly limit 60%, today's budget 43%)\n🟡 Weekly limit 60% · resets in 4d 12h",
    `over text: ${JSON.stringify(over.tip.text)}`,
  );
  assert(
    ok.tip.rows.map((r) => `${r.tone} ${r.text}`).join(" | ") ===
      "good On budget (Weekly 10%, today's budget 43%) | good Weekly 10% · resets in 4d 12h | bad 5-hour 85% · resets in 4d 12h",
    `rows: ${JSON.stringify(ok.tip.rows)}`,
  );
}

// Hidden and failing tools get no ring.
{
  const failing = { ...tool("cursor", "Cursor", [limit("Monthly", 5, 3, 30 * DAY)]), status: "error" as const };
  const snap = {
    providers: [
      tool("claude", "Claude", [limit("Weekly", 5, 3)]),
      tool("codex", "Codex", [limit("Weekly", 5, 3)]),
      failing,
    ],
  } as unknown as UsageSnapshot;
  const rings = trayRings(snap, ["codex"], noon);
  assert(rings.length === 1 && rings[0].source === "claude", `hidden/failing skipped: ${rings.map((r) => r.source)}`);
}

if (failures.length) throw new Error(`trayRings checks failed:\n${failures.join("\n")}`);
console.log("trayRings checks passed");
