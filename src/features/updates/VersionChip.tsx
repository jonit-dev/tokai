import { Show } from "solid-js";
import { openUpdate, openWhatsNew } from "../../lib/takeover";
import { waitingUpdate } from "../../lib/updates";
import "../../styles/updates.css";

/**
 * The running version beside the tokai name. It opens What's new for this
 * version; while a newer one waits on GitHub it turns into the update pill.
 */
export default function VersionChip() {
  return (
    <Show
      when={waitingUpdate()}
      fallback={
        <button
          type="button"
          class="app-version app-version--button"
          title={`Tokai version ${__APP_VERSION__}: what's new`}
          onClick={openWhatsNew}
        >
          v{__APP_VERSION__}
        </button>
      }
    >
      {(update) => (
        <button
          type="button"
          class="app-update"
          title={`Tokai ${update().version} is available (you have ${update().current}). Click to update.`}
          onClick={openUpdate}
        >
          <span class="app-update__ping" aria-hidden="true" />
          Update to {update().version}
        </button>
      )}
    </Show>
  );
}
