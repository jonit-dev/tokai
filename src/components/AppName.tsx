import "../styles/app-name.css";

/** The tokai name with the running version beside it: the panel header and the Analytics bar. */
export default function AppName(props: { class?: string }) {
  return (
    <>
      <span class={props.class}>tokai</span>
      <span class="app-version" title={`Tokai version ${__APP_VERSION__}`}>
        v{__APP_VERSION__}
      </span>
    </>
  );
}
