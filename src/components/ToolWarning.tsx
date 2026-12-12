import { Show } from "solid-js";
import { backAtClock } from "../lib/resetClock";
import { trayRing } from "../lib/trayRings";
import type { ProviderUsage } from "../lib/types";
import { blockedNow } from "../lib/useFirst";
import "../styles/attention.css";

/**
 * "Limit reached" beside a tool's name on the All tab, while the tool cannot be used: its main
 * limit or a whole-tool limit is spent. The same rule as the tray ring's badge (`trayRing`);
 * hover says which limit and when it comes back. A full side pool never shows it.
 * With a known reset, the mark also says when usage is available again ("back at 18:25").
 * Worked out in an accessor, so a refresh that moves the reset updates the text.
 */
export default function ToolWarning(props: { provider: ProviderUsage | undefined }) {
  const flag = () => {
    const provider = props.provider;
    if (!provider) return null;
    const now = Date.now() / 1000;
    const ring = trayRing(provider, now);
    if (!ring?.alert) return null;
    const back = backAtClock(blockedNow(provider, now)?.backAt ?? null, now);
    // "Weekly limit reached, back in 2h 52m (at 18:25)": the countdown and the clock, "back" once.
    return { back, title: back ? `${ring.summary} (${back.replace(/^back /, "")})` : ring.summary };
  };
  return (
    <Show when={flag()}>
      {(f) => (
        <span class="tool-flag" title={f().title}>
          {f().back ? `Limit reached · ${f().back}` : "Limit reached"}
        </span>
      )}
    </Show>
  );
}
