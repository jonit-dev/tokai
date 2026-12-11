import { weeklyOf } from "./burn.ts";
import { trayMainLimit } from "./trayStatus.ts";
import type { ProviderUsage, UsageLimit, UsageSnapshot } from "./types.ts";
import { isMoney } from "./useFirst.ts";

const DAY = 86_400;

export type Tone = "good" | "warn" | "bad";

/** One tool's tray ring: what to draw, its row in the hover card, and its menu lines. */
export type TrayRing = {
  source: ProviderUsage["source"];
  name: string;
  /** Used share of the ring's limit, 0–100, rounded so a refresh that changes nothing redraws nothing. */
  used: number;
  /** Where the white dent sits: the share the limit may reach by the end of today. Null for windows under a day. */
  budget: number | null;
  /** Past today's budget, or a whole-tool limit is spent: the red "!" badge. */
  alert: boolean;
  /** Red past today's budget or with a spent limit, amber above the even pace now or from 80% used, else green. */
  tone: Tone;
  /** The tool's row in the hover card, after its name: "over today's budget (Weekly 62% of 43%)". */
  summary: string;
  /** Every limit, for the ring's tray menu (Linux). */
  lines: string[];
  /** This tool's hover card. */
  tip: TrayTip;
};

/** A ring's hover card: "Tokai: Codex alert", its burn status, then a colored row per limit. */
export type TrayTip = {
  title: string;
  alert: boolean;
  rows: { tone: Tone; text: string }[];
  /** The card as plain text, for Linux trays, which show it on hover (the item's tooltip). */
  text: string;
};

const DOT: Record<Tone, string> = { good: "🟢", warn: "🟡", bad: "🔴" };

/**
 * The share of a limit an even pace may use by the end of the local day:
 * `(end of today - window start) / window`. A weekly limit on its third day
 * allows 3/7 = 43%. Null for windows shorter than a day (no daily budget).
 */
export function dayBudget(limit: UsageLimit, now: number): number | null {
  const midnight = new Date(now * 1000);
  midnight.setHours(24, 0, 0, 0);
  return evenShare(limit, midnight.getTime() / 1000);
}

/** The share an even pace reaches at `at` (capped at the reset); null for windows under a day. */
function evenShare(limit: UsageLimit, at: number): number | null {
  if (!limit.resetsAt || !limit.windowSecs || limit.windowSecs < DAY) return null;
  const start = limit.resetsAt - limit.windowSecs;
  const until = Math.min(at, limit.resetsAt);
  return Math.round(Math.min(Math.max((until - start) / limit.windowSecs, 0), 1) * 100);
}

/** The limit a daily budget applies to: the weekly limit, else the fullest window of a day or more (Cursor's month). */
function budgetLimit(provider: ProviderUsage): UsageLimit | null {
  const weekly = weeklyOf(provider)?.limit;
  if (weekly) return weekly;
  const long = provider.limits.filter((l) => !isMoney(l) && l.resetsAt && (l.windowSecs ?? 0) >= DAY);
  return long.reduce<UsageLimit | null>((top, l) => (!top || l.usedPercent > top.usedPercent ? l : top), null);
}

const pct = (n: number) => `${Math.round(n)}%`;

const known = (l: UsageLimit) => !!l.resetsIn && l.resetsIn !== "unknown" && l.resetsIn !== "n/a";

/**
 * The status after the tool's name: "burning too fast (Weekly 62%, today's budget 43%)"
 * past today's budget, "above pace (Weekly 40%, pace now 36%, today's budget 43%)"
 * past the even pace now, else "on budget (…)".
 */
function summaryOf(
  ring: UsageLimit,
  budget: number | null,
  pace: number | null,
  spent: UsageLimit | undefined,
): string {
  if (spent) return `${spent.label} reached${known(spent) ? ` — back in ${spent.resetsIn}` : ""}`;
  const share = `${ring.label} ${pct(ring.usedPercent)}`;
  if (budget === null) return share;
  if (ring.usedPercent > budget) return `burning too fast (${share}, today's budget ${budget}%)`;
  if (pace !== null && ring.usedPercent > pace)
    return `above pace (${share}, pace now ${pace}%, today's budget ${budget}%)`;
  return `on budget (${share}, today's budget ${budget}%)`;
}

/** The menu's second line: "Weekly 62% · today's budget 43% · resets in 4d 2h". */
function headOf(ring: UsageLimit, budget: number | null): string {
  const parts = [`${ring.label} ${pct(ring.usedPercent)}`];
  if (budget !== null) parts.push(`today's budget ${budget}%`);
  if (known(ring)) parts.push(`resets in ${ring.resetsIn}`);
  return parts.join(" · ");
}

const toneOf = (l: UsageLimit): Tone => (l.usedPercent >= 100 ? "bad" : l.usedPercent >= 80 ? "warn" : "good");

/** "Weekly 62% · resets in 4d 2h". */
const limitRow = (l: UsageLimit) => ({
  tone: toneOf(l),
  text: `${l.label} ${pct(l.usedPercent)}${known(l) ? ` · resets in ${l.resetsIn}` : ""}`,
});

/** One tool's card: "Tokai: Codex alert" (or "Tokai: Codex"), its status, then its limits, main one first. */
function tipOf(name: string, alert: boolean, tone: Tone, summary: string, limits: UsageLimit[]): TrayTip {
  const title = alert ? `Tokai: ${name} alert` : `Tokai: ${name}`;
  const rows = [{ tone, text: summary.charAt(0).toUpperCase() + summary.slice(1) }, ...limits.map(limitRow)];
  const text = [`${tone === "good" ? "✅" : "⚠️"} ${title}`, ...rows.map((r) => `${DOT[r.tone]} ${r.text}`)].join("\n");
  return { title, alert, rows, text };
}

/** A connected tool's ring, or null when it has no limit to draw. */
export function trayRing(provider: ProviderUsage, now: number): TrayRing | null {
  if (provider.status && provider.status !== "connected") return null;
  const ring = budgetLimit(provider) ?? trayMainLimit(provider);
  if (!ring) return null;
  const budget = dayBudget(ring, now);
  const over = budget !== null && ring.usedPercent > budget;
  const pace = evenShare(ring, now);
  const ahead = pace !== null && ring.usedPercent > pace;
  const spent = provider.limits.find((l) => !isMoney(l) && l.usedPercent >= 100 && (!l.resetsAt || l.resetsAt > now));
  const summary = summaryOf(ring, budget, pace, spent);
  const tone: Tone = spent || over ? "bad" : ahead || ring.usedPercent >= 80 ? "warn" : "good";
  const rest = provider.limits.filter((l) => l !== ring && !isMoney(l)).sort((a, b) => b.usedPercent - a.usedPercent);
  const others = rest.map((l) => `${l.label} ${pct(l.usedPercent)}`);
  const alert = over || !!spent;
  return {
    source: provider.source,
    name: provider.name,
    used: Math.round(ring.usedPercent),
    budget,
    alert,
    tone,
    summary,
    lines: [`${DOT[tone]} ${provider.name}: ${summary}`, headOf(ring, budget), ...others],
    tip: tipOf(provider.name, alert, tone, summary, [ring, ...rest]),
  };
}

/** Rings for each connected tool the user keeps in the tray, in snapshot order. */
export function trayRings(snapshot: UsageSnapshot, hidden: readonly string[], now: number): TrayRing[] {
  return snapshot.providers.flatMap((p) => (hidden.includes(p.source) ? [] : (trayRing(p, now) ?? [])));
}
