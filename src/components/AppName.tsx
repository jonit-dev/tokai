import VersionChip from "../features/updates/VersionChip";
import "../styles/app-name.css";

/** The tokai name with the running version beside it (or the update pill): the panel header and the Analytics bar. */
export default function AppName(props: { class?: string }) {
  return (
    <>
      <span class={props.class}>tokai</span>
      <VersionChip />
    </>
  );
}
