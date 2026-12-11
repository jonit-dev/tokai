import type { JSX } from "solid-js";

let nextId = 0;

/**
 * A small "i" that explains a field. Shows on hover and on keyboard focus;
 * screen readers get the text through aria-describedby. With children, the
 * children are the trigger instead of the "i" (a score that explains itself).
 */
export default function InfoTip(props: { text: string; label?: string; children?: JSX.Element }) {
  const id = `info-tip-${++nextId}`;
  return (
    <span class="info-tip">
      <button
        type="button"
        class={props.children ? "info-tip__value" : "info-tip__btn"}
        aria-label={props.label ?? "What is this?"}
        aria-describedby={id}
      >
        {props.children ?? "i"}
      </button>
      <span role="tooltip" id={id} class="info-tip__bubble">
        {props.text}
      </span>
    </span>
  );
}
