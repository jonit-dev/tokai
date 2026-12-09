import { projectAverage, spanText, weeklyOf } from "./burn.ts";
import type { ProviderUsage, SourceId, UsageLimit } from "./types.ts";

/**
 * Which tool to use first so its limit does not reset with headroom left
 * while another tool still has room (issue #21). Built only from the limits
 * already in the snapshot: each tool's main limit, projected to its reset at
 * the pace it has averaged so far. That projection is an estimate, and the
 * panel says so.
 *
 * Pure, so `node src/lib/useFirst.check.ts` can check it.
 */

type Source = Exclude<SourceId, "all">;

/** Headroom below this share of the limit is not worth steering toward. */
const MIN_LEFT = 10;
const DAY = 86_400;

export type UseFirst = {
  source: Source;
  name: string;
  /** The limit the suggestion is about ("Weekly limit", "Other models"). */
  label: string;
  resetsAt: number;
  usedPercent: number;
  /** Estimated % of the limit still unused when it resets, at the pace so far. */
  leftPct: number;
};

/** Money rows (on-demand spend, extra credits) are wallets, not limits that expire. */
function isMoney(limit: UsageLimit): boolean {
  return /\$/.test(limit.detail ?? "");
}

/**
 * A tool's main limit: its overall weekly one, else (a monthly plan such as
 * Cursor) the ring's limit when it runs a day or longer.
 */
export function mainLimit(provider: ProviderUsage, now: number): UsageLimit | null {
  const weekly = weeklyOf(provider)?.limit;
  const long = (l: UsageLimit) => !isMoney(l) && !!l.resetsAt && l.resetsAt > now && (l.windowSecs ?? 0) >= DAY;
  if (weekly && long(weekly)) return weekly;
  const hero = provider.limits.find((l) => l.label === provider.heroLabel);
  return hero && long(hero) ? hero : null;
}

/** A limit at 100% that has not reset yet: the tool cannot be used right now. */
function blocked(provider: ProviderUsage, now: number): boolean {
  return provider.limits.some((l) => !isMoney(l) && l.usedPercent >= 100 && (!l.resetsAt || l.resetsAt > now));
}

/**
 * Tools to use first, soonest reset first. A tool shows up only when it is
 * read live, can be used now, and would reset with at least `MIN_LEFT`% unused.
 * Empty unless at least two tools are usable: with one, there is no choice.
 */
export function useFirstOrder(providers: ProviderUsage[], now: number): UseFirst[] {
  const usable = providers.flatMap((provider) => {
    if (provider.status && provider.status !== "connected") return [];
    if (blocked(provider, now)) return [];
    const limit = mainLimit(provider, now);
    return limit?.resetsAt ? [{ provider, limit, resetsAt: limit.resetsAt }] : [];
  });
  if (usable.length < 2) return [];
  return usable
    .map(({ provider, limit, resetsAt }) => {
      const projection = projectAverage(limit, now);
      const left = projection ? (projection.runsOutAt === null ? 100 - projection.endPct : 0) : 100 - limit.usedPercent;
      return {
        source: provider.source,
        name: provider.name,
        label: limit.label,
        resetsAt,
        usedPercent: limit.usedPercent,
        leftPct: Math.max(0, Math.round(left)),
      };
    })
    .filter((item) => item.leftPct >= MIN_LEFT)
    .sort((a, b) => a.resetsAt - b.resetsAt || b.leftPct - a.leftPct);
}

/** "~40% unused at reset in 6h 10m" */
export function useFirstDetail(item: UseFirst, now: number): string {
  return `~${item.leftPct}% unused at reset in ${spanText(item.resetsAt - now)}`;
}

/** The hint's tooltip: which limit, and that the figure is an estimate. */
export function useFirstTitle(item: UseFirst, now: number): string {
  return (
    `${item.name} · ${item.label}: ${item.usedPercent}% used, resets in ${spanText(item.resetsAt - now)}. ` +
    `At its average pace so far (estimated), about ${item.leftPct}% would go unused. ` +
    "Open Analytics → Limits for every limit."
  );
}

/** `sources` with the suggested tools first, in suggestion order; the rest keep theirs. */
export function orderByUseFirst<T extends Source>(sources: T[], order: UseFirst[]): T[] {
  const rank = (source: T) => {
    const at = order.findIndex((item) => item.source === source);
    return at < 0 ? order.length : at;
  };
  return [...sources].sort((a, b) => rank(a) - rank(b));
}
