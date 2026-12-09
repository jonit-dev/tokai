import { createMemo, Show } from "solid-js";
import { openAnalyticsOn, readUseFirst } from "../lib/layout";
import type { UsageSnapshot } from "../lib/types";
import { orderByUseFirst, type UseFirst, useFirstDetail, useFirstOrder, useFirstTitle } from "../lib/useFirst";
import { ModelMark } from "./icons";

const NAMES: Record<UseFirst["source"], string> = {
  claude: "Claude",
  codex: "Codex",
  cursor: "Cursor",
  opencode: "OpenCode",
  agy: "Antigravity",
};

/**
 * The All tab's suggestion, worked out again with each snapshot so the
 * countdown is as fresh as the figures. Settings → Layout turns it on or off;
 * the panel is rebuilt when Analytics closes, so reading those once is enough.
 */
export function createUseFirst(props: { snapshot: UsageSnapshot; savedAt: number | null }) {
  const prefs = readUseFirst();
  return createMemo(() => {
    const now = Math.floor(Date.now() / 1000);
    const order = prefs.hint ? useFirstOrder(props.snapshot.providers, now) : [];
    // Shown once every tool has answered and the figures are this launch's.
    const settled = !props.snapshot.pending?.length && props.savedAt === null;
    return {
      now,
      first: settled ? (order[0] ?? null) : null,
      /** The All tab's cards: suggested tools first when Settings asks for it. */
      arrange: <T extends UseFirst["source"]>(sources: T[]) =>
        prefs.hint && prefs.sort ? orderByUseFirst(sources, order) : sources,
    };
  });
}

/** "Use Codex first   ~40% unused at reset in 6h ›": opens Analytics → Limits. */
export default function UseFirstHint(props: { item: UseFirst | null; now: number; onOpenAnalytics: () => void }) {
  const open = () => {
    openAnalyticsOn("limits");
    props.onOpenAnalytics();
  };
  return (
    <Show when={props.item}>
      {(item) => (
        <button type="button" class="use-first" title={useFirstTitle(item(), props.now)} onClick={open} data-no-drag>
          <ModelMark source={item().source} />
          <span class="use-first__lead">
            Use <strong>{NAMES[item().source]}</strong> first
          </span>
          <span class="use-first__detail">{useFirstDetail(item(), props.now)}</span>
          <span class="use-first__chevron" aria-hidden="true">
            ›
          </span>
        </button>
      )}
    </Show>
  );
}
