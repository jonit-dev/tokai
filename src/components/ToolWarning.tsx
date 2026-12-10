import { Show } from "solid-js";
import { trayRing } from "../lib/trayRings";
import type { ProviderUsage } from "../lib/types";
import "../styles/attention.css";

/**
 * A small red "!" when a tool needs attention though it works: past today's
 * even share of its weekly (or monthly) limit, or with a limit spent. The
 * same rule as the tray ring's badge (`trayRing`); hover says why.
 */
export default function ToolWarning(props: { provider: ProviderUsage | undefined }) {
  const ring = () => (props.provider ? trayRing(props.provider, Date.now() / 1000) : null);
  return (
    <Show when={ring()?.alert ? ring() : null}>
      {(r) => (
        <span class="tool-warning" role="img" aria-label={`${r().name}: ${r().summary}`} title={r().summary}>
          !
        </span>
      )}
    </Show>
  );
}
