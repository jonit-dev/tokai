import type { Weekly } from "../../lib/burn";

/** Helpers shared by the Live cards (burn gauge, quota chart). */

export const HOUR = 3600;

/** "Sun 11:54" in the user's locale, 24-hour clock. */
export function when(unixSecs: number): string {
  return new Date(unixSecs * 1000).toLocaleString(undefined, {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/** A source's line and swatch color. New sources set `--series-<id>` beside the others. */
export const seriesColor = (source: string) => `var(--series-${source}, var(--tokai-accent))`;

/** One line per limit: a source's second and third limits take lighter shades of its color. */
export function limitColor(limits: Weekly[], at: number): string {
  const base = seriesColor(limits[at].source);
  const nth = limits.slice(0, at).filter((w) => w.source === limits[at].source).length;
  return nth === 0 ? base : `color-mix(in srgb, ${base} ${nth === 1 ? 60 : 35}%, var(--tokai-fg))`;
}

/** "Codex", or "Cursor · Grok Bot weekly" when a tool's limits are drawn one by one. */
export const limitName = (w: Weekly) => (w.meterOnly ? `${w.name} · ${w.limit.label}` : w.name);
export const limitKey = (w: Weekly) => `${w.source}:${w.limit.label}`;
