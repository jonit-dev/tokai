/**
 * Self-check for the tray tooltip and warning dot. Run:
 * `node src/lib/trayStatus.check.ts` (Node 22.18+ strips the types).
 */

import { trayStatus } from "./trayStatus.ts";
import type { ProviderUsage, UsageLimit, UsageSnapshot } from "./types.ts";

const failures: string[] = [];
function assert(ok: unknown, msg: string) {
  if (!ok) failures.push(msg);
}

function limit(label: string, used: number, detail?: string): UsageLimit {
  return { label, usedPercent: used, resetsIn: "", detail: detail ?? null };
}

function tool(
  source: ProviderUsage["source"],
  name: string,
  limits: UsageLimit[],
  extra: Partial<ProviderUsage> = {},
): ProviderUsage {
  return { id: source, name, symbol: "", plan: "", source, limits, confidence: "high", status: "connected", ...extra };
}

const snap = (providers: ProviderUsage[]) => ({ providers }) as unknown as UsageSnapshot;

// Issue #28: Grok Bot weekly at 94% is named, not shown as Cursor's figure.
{
  const { tooltip, warn } = trayStatus(
    snap([
      tool("codex", "Codex", [limit("5-hour limit", 20), limit("Weekly limit", 83)], { heroLabel: "Weekly limit" }),
      tool(
        "cursor",
        "Cursor",
        [
          limit("Cursor models", 2),
          limit("Other models", 4),
          limit("On-demand", 0, "$0.00 / $50.00"),
          limit("Grok Bot weekly", 94),
        ],
        { heroLabel: "Other models" },
      ),
      tool("agy", "Antigravity", [limit("Gemini weekly", 100), limit("Claude and GPT weekly", 0)], {
        heroLabel: "Gemini weekly",
      }),
    ]),
  );
  assert(
    tooltip === "Tokai: Codex 83%, Cursor 4% (Grok Bot weekly 94%), Antigravity 100%",
    `#28 tooltip, got ${tooltip}`,
  );
  assert(warn, "#28: limits at 80% or more light the dot");
}

// Only a side pool is hot: the dot lights, and the tooltip names it.
{
  const { tooltip, warn } = trayStatus(
    snap([
      tool("cursor", "Cursor", [limit("Cursor models", 10), limit("Grok Bot weekly", 85)], {
        heroLabel: "Cursor models",
      }),
    ]),
  );
  assert(warn && tooltip === "Tokai: Cursor 10% (Grok Bot weekly 85%)", `side pool, got ${tooltip}`);
}

// A spend cap at 100% lights the dot and is named too.
{
  const { tooltip, warn } = trayStatus(
    snap([
      tool("cursor", "Cursor", [limit("Cursor models", 10), limit("On-demand", 100, "$50.00 / $50.00")], {
        heroLabel: "Cursor models",
      }),
    ]),
  );
  assert(warn && tooltip === "Tokai: Cursor 10% (On-demand 100%)", `spend cap, got ${tooltip}`);
}

// Claude has no heroLabel: its fullest whole-account limit, not the per-model pool.
{
  const { tooltip, warn } = trayStatus(
    snap([
      tool("claude", "Claude Code", [
        limit("Current Session", 42),
        limit("Weekly · all models", 30),
        limit("Fable weekly", 60),
      ]),
    ]),
  );
  assert(!warn && tooltip === "Tokai: Claude 42%", `claude main, got ${tooltip}`);
}

// Nothing hot: no dot. Failing tools and tools with no limits are left out.
{
  const { tooltip, warn } = trayStatus(
    snap([
      tool("codex", "Codex", [limit("Weekly limit", 40)], { heroLabel: "Weekly limit" }),
      tool("cursor", "Cursor", [limit("Cursor models", 99)], { status: "error" }),
      tool("opencode", "OpenCode", []),
    ]),
  );
  assert(!warn && tooltip === "Tokai: Codex 40%", `quiet, got ${tooltip}`);
}

assert(trayStatus(snap([])).tooltip === "Tokai", "no tools");

if (failures.length) throw new Error(`trayStatus checks failed:\n${failures.join("\n")}`);
console.log("trayStatus checks passed");
