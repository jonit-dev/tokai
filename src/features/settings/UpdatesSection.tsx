import { createResource, Match, Switch } from "solid-js";
import { openUpdate, openWhatsNew } from "../../lib/takeover";
import { autoCheck, checkForUpdate, installKind, setAutoCheck, updateBusy, updateState } from "../../lib/updates";

/** When the last check said there was nothing newer, in words. */
function checkedAgo(at: number): string {
  const minutes = Math.round((Date.now() - at) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.round(minutes / 60)} h ago`;
}

/** Settings → Updates: automatic checks, a check by hand, and What's new. */
export default function UpdatesSection() {
  const [kind] = createResource(installKind);
  const status = () => {
    const s = updateState();
    switch (s.phase) {
      case "checking":
        return "Checking GitHub…";
      case "current":
        return `Up to date (checked ${checkedAgo(s.checkedAt)}).`;
      case "failed":
        return s.update ? `${s.update.version} could not be installed.` : "The last check could not reach GitHub.";
      case "idle":
        return autoCheck() ? "Checks shortly after launch." : "Not checked yet.";
      default:
        return `Tokai ${s.update.version} is available.`;
    }
  };

  return (
    <section class="card settings-section">
      <h2 class="card__title">Updates</h2>
      <div class="setting">
        <div class="setting__text">
          <span class="setting__label">Tokai {__APP_VERSION__}</span>
          <span class="setting__hint" aria-live="polite">
            {status()}
            {kind() && !kind()?.canInstall ? ` ${kind()?.note}` : ""}
          </span>
        </div>
        <Switch
          fallback={
            <button
              type="button"
              class="analytics__back"
              disabled={updateState().phase === "checking"}
              onClick={() => void checkForUpdate(true)}
            >
              Check now
            </button>
          }
        >
          <Match when={"update" in updateState() || updateBusy()}>
            <button type="button" class="analytics__back" onClick={openUpdate}>
              Update…
            </button>
          </Match>
        </Switch>
      </div>
      <div class="setting">
        <div class="setting__text">
          <span class="setting__label" id="auto-update-label">
            Check for updates automatically
          </span>
          <span class="setting__hint">
            At launch and every 6 hours, Tokai reads one small public file from GitHub. Nothing is sent, and nothing
            installs until you click Update.
          </span>
        </div>
        <button
          type="button"
          role="switch"
          class={`switch${autoCheck() ? " is-on" : ""}`}
          aria-checked={autoCheck()}
          aria-labelledby="auto-update-label"
          onClick={() => setAutoCheck(!autoCheck())}
        >
          <span class="switch__knob" />
        </button>
      </div>
      <div class="setting">
        <div class="setting__text">
          <span class="setting__label">What's new</span>
          <span class="setting__hint">The tour of this version's features, as after an update.</span>
        </div>
        <button type="button" class="analytics__back" onClick={openWhatsNew}>
          Show
        </button>
      </div>
    </section>
  );
}
