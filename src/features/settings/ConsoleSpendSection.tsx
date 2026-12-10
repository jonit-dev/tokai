import { createResource, createSignal, Show } from "solid-js";
import { consoleKeyHint, removeConsoleKey, saveConsoleKey } from "../../lib/consoleKey";
import { isBrowserPreview } from "../../lib/usage";

/**
 * Settings → Claude Console spend: paste or remove the Admin key that lets the
 * Claude card's API row show this month's Console spend. The key never comes
 * back to the page; only its last four characters do.
 */
export default function ConsoleSpendSection() {
  const [loaded] = createResource(consoleKeyHint);
  const [hint, setHint] = createSignal<string | null | undefined>(undefined);
  const [draft, setDraft] = createSignal("");
  const [note, setNote] = createSignal("");
  const saved = () => (hint() === undefined ? (loaded() ?? null) : hint());

  async function save() {
    try {
      setHint(await saveConsoleKey(draft()));
      setDraft("");
      setNote("Saved. The API row on the Claude card fills in after the next refresh.");
    } catch (err) {
      setNote(`Could not save: ${String(err)}`);
    }
  }

  async function remove() {
    try {
      await removeConsoleKey();
      setHint(null);
      setNote("Removed. The API row shows the included credit again.");
    } catch (err) {
      setNote(`Could not remove: ${String(err)}`);
    }
  }

  return (
    <section class="card settings-section">
      <h2 class="card__title">Claude Console spend</h2>
      <p class="setting__hint">
        Fills the API row on the Claude card with this month's Console spend, read from Anthropic's Cost Analytics. It
        needs an Admin API key from a Console organization (or a <code>read:analytics</code> key on Claude Enterprise).
        An Admin key can manage your whole organization: use one you can revoke. Tokai keeps it in a file only you can
        read on this computer and sends it only to Anthropic's cost endpoint.
      </p>
      <Show
        when={saved()}
        fallback={
          <div class="setting">
            <div class="setting__text">
              <label class="setting__label" for="console-admin-key">
                Admin API key
              </label>
              <span class="setting__hint" role="status">
                {note() || (isBrowserPreview ? "Saving keys needs the app." : "Not set. The API row stays a note.")}
              </span>
            </div>
            <input
              id="console-admin-key"
              class="theme-picker__select setting__input"
              type="password"
              autocomplete="off"
              spellcheck={false}
              placeholder="sk-ant-admin…"
              value={draft()}
              onInput={(e) => setDraft(e.currentTarget.value)}
            />
            <button
              type="button"
              class="analytics__back"
              disabled={!draft().trim() || isBrowserPreview}
              onClick={() => void save()}
            >
              Save
            </button>
          </div>
        }
      >
        {(h) => (
          <div class="setting">
            <div class="setting__text">
              <span class="setting__label">Admin API key</span>
              <span class="setting__hint" role="status">
                {note() || `Saved (ending ${h()}). Spend is read at most every 15 minutes.`}
              </span>
            </div>
            <button type="button" class="analytics__back" onClick={() => void remove()}>
              Remove
            </button>
          </div>
        )}
      </Show>
    </section>
  );
}
