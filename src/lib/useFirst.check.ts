/**
 * Self-check for the "use first" suggestion. Run:
 * `node src/lib/useFirst.check.ts` (Node 22.18+ strips the types).
 */

import type { ProviderUsage, UsageLimit } from "./types.ts";
import { mainLimit, useFirstDetail, useFirstOrder } from "./useFirst.ts";

const failures: string[] = [];
function assert(ok: unknown, msg: string) {
  if (!ok) failures.push(msg);
}

const HOUR = 3600;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const now = 1_800_000_000;

/** A limit `elapsed` seconds into its window, `used`% used. */
function limit(label: string, used: number, elapsed: number, windowSecs = WEEK, detail?: string): UsageLimit {
  return {
    label,
    usedPercent: used,
    resetsIn: "",
    resetsAt: now - elapsed + windowSecs,
    windowSecs,
    detail: detail ?? null,
  };
}

function tool(
  source: ProviderUsage["source"],
  limits: UsageLimit[],
  extra: Partial<ProviderUsage> = {},
): ProviderUsage {
  return {
    id: source,
    name: source,
    symbol: "",
    plan: "",
    source,
    limits,
    confidence: "high",
    status: "connected",
    ...extra,
  };
}

// Soonest reset with headroom comes first.
{
  const order = useFirstOrder(
    [
      tool("claude", [limit("Weekly · all models", 20, 2 * DAY)]), // resets in 5d
      tool("codex", [limit("5-hour limit", 10, HOUR, 5 * HOUR), limit("Weekly limit", 30, 6 * DAY)]), // resets in 1d
    ],
    now,
  );
  assert(order[0]?.source === "codex", `soonest reset first, got ${order.map((o) => o.source)}`);
  assert(order.length === 2, "both tools have headroom");
  // 30% in 6 days -> 35% at reset -> 65% left.
  assert(order[0]?.leftPct === 65, `codex left at reset, got ${order[0]?.leftPct}`);
  assert(useFirstDetail(order[0], now) === "~65% unused at reset in 1d 0h", useFirstDetail(order[0], now));
}

// A limit on pace to run out before its reset has no headroom to steer toward.
{
  const order = useFirstOrder(
    [tool("claude", [limit("Weekly · all models", 20, 2 * DAY)]), tool("codex", [limit("Weekly limit", 90, 3 * DAY)])],
    now,
  );
  assert(order.length === 1 && order[0].source === "claude", "a tool running out is not suggested");
}

// One usable tool: nothing to choose between.
assert(useFirstOrder([tool("claude", [limit("Weekly · all models", 20, 2 * DAY)])], now).length === 0, "one tool");

// A tool at 100% now (5-hour window spent) cannot be used first, and leaves one usable tool.
assert(
  useFirstOrder(
    [
      tool("claude", [limit("Weekly · all models", 20, 2 * DAY)]),
      tool("codex", [limit("5-hour limit", 100, HOUR, 5 * HOUR), limit("Weekly limit", 30, 6 * DAY)]),
    ],
    now,
  ).length === 0,
  "a blocked tool is not usable",
);

// A failing or unset tool is skipped: its figures are old.
assert(
  useFirstOrder(
    [
      tool("claude", [limit("Weekly · all models", 20, 2 * DAY)]),
      tool("codex", [limit("Weekly limit", 30, 6 * DAY)], { status: "error" }),
    ],
    now,
  ).length === 0,
  "a failing tool is not usable",
);

// Monthly plan: the ring's limit stands in; money rows never count.
{
  const cursor = tool(
    "cursor",
    [
      limit("Cursor models", 14, 12 * DAY, 30 * DAY),
      limit("Other models", 30, 12 * DAY, 30 * DAY),
      limit("On-demand", 100, 12 * DAY, 30 * DAY, "$40.00 / $40.00"),
    ],
    { heroLabel: "Other models" },
  );
  assert(mainLimit(cursor, now)?.label === "Other models", "monthly plan uses the ring's limit");
  const order = useFirstOrder([cursor, tool("claude", [limit("Weekly · all models", 10, 1 * DAY)])], now);
  assert(order.length === 2, "a spent on-demand wallet does not block Cursor");
}

// A limit that has not started (0% used) has all its room left.
{
  const order = useFirstOrder(
    [tool("agy", [limit("Gemini weekly", 0, HOUR)]), tool("claude", [limit("Weekly · all models", 10, 1 * DAY)])],
    now,
  );
  assert(order.find((o) => o.source === "agy")?.leftPct === 100, "unused limit keeps 100% left");
}

if (failures.length) throw new Error(`useFirst checks failed:\n${failures.join("\n")}`);
console.log("useFirst checks passed");
