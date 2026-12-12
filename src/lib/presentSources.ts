import { freshTokens, SOURCE_ORDER, sum } from "./history";
import type { HourBucket, SourceId, UsageSnapshot } from "./types";
import { sourceStatus } from "./usageRows";

type ProviderSource = Exclude<SourceId, "all">;

/**
 * The tools the user has, in the usual order: set up (working, failing or still
 * being checked), or with measured tokens in `buckets`. A tool that is not set up
 * and left no tokens stays out of legends and lists; one that left tokens keeps
 * them, named, so a column is never drawn in a color the legend does not explain.
 */
export function presentSources(
  snapshot: Pick<UsageSnapshot, "providers" | "pending">,
  buckets: HourBucket[],
): ProviderSource[] {
  const measured = new Set(buckets.filter((b) => freshTokens(b) > 0).map((b) => b.source));
  return SOURCE_ORDER.filter((s) => measured.has(s) || sourceStatus(snapshot, s) !== "not_set_up");
}

/** Tokens per source, in the usual order, leaving out sources with none. */
export function sourceShares(buckets: HourBucket[]): { source: ProviderSource; tokens: number }[] {
  return SOURCE_ORDER.map((source) => ({
    source,
    tokens: sum(buckets.filter((b) => b.source === source)).tokens,
  })).filter((part) => part.tokens > 0);
}

/** The sources a chart's legend names: one picked source, or every tool the user has (#75). */
export function legendSources(
  snapshot: Pick<UsageSnapshot, "providers" | "pending">,
  buckets: HourBucket[],
  source: SourceId,
): ProviderSource[] {
  return source === "all" ? presentSources(snapshot, buckets) : [source];
}
