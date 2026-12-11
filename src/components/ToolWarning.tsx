import { Show } from "solid-js";
import { trayRing } from "../lib/trayRings";
import type { ProviderUsage } from "../lib/types";
import "../styles/attention.css";

/**
 * "Limit reached" beside a tool's name on the All tab, while the tool cannot be used: its main
 * limit or a whole-tool limit is spent. The same rule as the tray ring's badge (`trayRing`);
 * hover says which limit and when it comes back. A full side pool never shows it.
 */
export default function ToolWarning(props: { provider: ProviderUsage | undefined }) {
  const ring = () => (props.provider ? trayRing(props.provider, Date.now() / 1000) : null);
  return (
    <Show when={ring()?.alert ? ring() : null}>
      {(r) => (
        <span class="tool-flag" title={r().summary}>
          Limit reached
        </span>
      )}
    </Show>
  );
}
