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

// Under budget: no badge, the weekly limit drives the ring even when the 5-hour is fuller.
{
  const r = trayRing(tool("claude", "Claude", [limit("5-hour", 70, 0.1, 5 * 3600), limit("Weekly", 30, 3)]), noon);
  assert(r?.used === 30 && r.budget === 43 && !r.alert, `under budget: ${JSON.stringify(r)}`);
  assert(r?.tone === "good" && r.summary === "on budget (Weekly 30%, today's budget 43%)", `summary: ${r?.summary}`);
  assert(r?.lines[0] === "🟢 Claude: on budget (Weekly 30%, today's budget 43%)", `first menu line: ${r?.lines[0]}`);
  assert(r?.lines[1] === "Weekly 30% · today's budget 43% · resets in 4d 12h", `head line: ${r?.lines[1]}`);
  assert(r?.lines[2] === "5-hour 70%", `other limits follow: ${r?.lines[2]}`);
}

// Above the even pace now (noon of day 3: 36%) but under today's budget (43%): amber, no badge.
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

// Over budget: badge, and the title says so.
{
  const r = trayRing(tool("codex", "Codex", [limit("Weekly limit", 60, 3)]), noon);
  assert(r?.alert && r.tone === "bad", `over budget: ${JSON.stringify(r)}`);
  assert(r?.summary === "burning too fast (Weekly limit 60%, today's budget 43%)", `over summary: ${r?.summary}`);
}

// A spent 5-hour limit raises the badge even under the weekly budget.
{
  const r = trayRing(tool("claude", "Claude", [limit("5-hour", 100, 0.1, 5 * 3600), limit("Weekly", 20, 3)]), noon);
  assert(r?.alert && r.summary === "5-hour reached — back in 4d 12h", `spent limit: ${r?.summary}`);
}

// Each ring has its own card: its burn status, then its limits, main one first.
{
  const ok = trayRing(tool("claude", "Claude", [limit("5-hour", 85, 0.1, 5 * 3600), limit("Weekly", 10, 3)]), noon);
  const over = trayRing(tool("codex", "Codex", [limit("Weekly limit", 60, 3)]), noon);
  if (!ok || !over) throw new Error("rings expected");
  assert(over.tip.title === "Tokai: Codex alert" && over.tip.alert, `alert card: ${over.tip.title}`);
  assert(ok.tip.title === "Tokai: Claude" && !ok.tip.alert, `calm card: ${ok.tip.title}`);
  assert(
    over.tip.text ===
      "⚠️ Tokai: Codex alert\n🔴 Burning too fast (Weekly limit 60%, today's budget 43%)\n🟢 Weekly limit 60% · resets in 4d 12h",
    `alert text: ${JSON.stringify(over.tip.text)}`,
  );
  assert(
    ok.tip.rows.map((r) => `${r.tone} ${r.text}`).join(" | ") ===
      "good On budget (Weekly 10%, today's budget 43%) | good Weekly 10% · resets in 4d 12h | warn 5-hour 85% · resets in 4d 12h",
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
