import type { ProviderUsage, UsageLimit, UsageSnapshot } from "./types.ts";
import { isMoney, wholeTool } from "./useFirst.ts";

const SHORT_NAMES: Record<string, string> = { claude: "Claude", codex: "Codex", cursor: "Cursor" };

/** A limit at or past this share lights the tray icon's warning dot. */
export const TRAY_WARN_PERCENT = 80;

/**
 * The limit the panel's ring shows for a tool: its `heroLabel` row; without
 * one (Claude), its fullest whole-tool limit (session, 5-hour, weekly), never
 * a per-model pool or a wallet.
 */
export function trayMainLimit(provider: ProviderUsage): UsageLimit | null {
  const hero = provider.limits.find((l) => l.label === provider.heroLabel);
  if (hero) return hero;
  const fullest = (rows: UsageLimit[]) =>
    rows.reduce<UsageLimit | null>((top, l) => (!top || l.usedPercent > top.usedPercent ? l : top), null);
  const plain = provider.limits.filter((l) => !isMoney(l));
  return fullest(plain.filter(wholeTool)) ?? fullest(plain) ?? provider.limits[0] ?? null;
}

/**
 * The tray tooltip, "Tokai: Claude 42%, Codex 80%, Cursor 2% (Grok Bot weekly 94%)",
 * and whether to light the warning dot.
 *
 * Each connected tool shows the same limit as its ring in the panel. The dot
 * lights when any limit of any tool is at `TRAY_WARN_PERCENT` or more, and
 * every limit that lights it is in the tooltip: the main one as the tool's
 * figure, any other (a side pool such as Grok Bot weekly, a spend cap) by its
 * own name in parentheses, so a side pool never reads as the tool's figure.
 */
export function trayStatus(snapshot: UsageSnapshot): { tooltip: string; warn: boolean } {
  const parts: string[] = [];
  let warn = false;
  for (const provider of snapshot.providers) {
    if (provider.status && provider.status !== "connected") continue;
    const main = trayMainLimit(provider);
    if (!main) continue;
    const hot = provider.limits.filter((l) => l !== main && l.usedPercent >= TRAY_WARN_PERCENT);
    if (main.usedPercent >= TRAY_WARN_PERCENT || hot.length) warn = true;
    const side = hot.map((l) => `${l.label} ${Math.round(l.usedPercent)}%`).join(", ");
    const name = SHORT_NAMES[provider.source] ?? provider.name;
    parts.push(`${name} ${Math.round(main.usedPercent)}%${side ? ` (${side})` : ""}`);
  }
  return { tooltip: parts.length ? `Tokai: ${parts.join(", ")}` : "Tokai", warn };
}
