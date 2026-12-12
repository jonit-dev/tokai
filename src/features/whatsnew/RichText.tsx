import { For, Match, Switch } from "solid-js";
import type { Inline } from "../../lib/releaseNotes";
import { canOpen, openPage } from "../../lib/updates";

/** Release-note text: bold, code, and links that open in the browser. */
export default function RichText(props: { runs: Inline[] }) {
  return (
    <For each={props.runs}>
      {(run) => (
        <Switch fallback={run.v}>
          <Match when={run.t === "bold"}>
            <strong>{run.v}</strong>
          </Match>
          <Match when={run.t === "code"}>
            <code>{run.v}</code>
          </Match>
          <Match when={"href" in run && run}>
            {(link) => (
              <a
                class={`rich-link rich-link--${link().t}`}
                href={link().href}
                title={link().href}
                onClick={(e) => {
                  e.preventDefault();
                  if (canOpen(link().href)) openPage(link().href);
                }}
              >
                {link().v}
              </a>
            )}
          </Match>
        </Switch>
      )}
    </For>
  );
}
