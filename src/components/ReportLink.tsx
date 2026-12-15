import { osName, reportUrl } from "../lib/reportIssue";
import type { UsageSnapshot } from "../lib/types";
import { openPage } from "../lib/updates";
import "../styles/report.css";

/**
 * "Report this problem": a prefilled GitHub issue for a tool Tokai cannot
 * read (its message, where it looked, Tokai's version and the system, home
 * folders removed). Opens in the browser for the user to read and submit.
 */
export default function ReportLink(props: {
  snapshot: UsageSnapshot;
  source: keyof NonNullable<UsageSnapshot["checks"]>;
  tool: string;
  status: string;
  note?: string;
  class?: string;
}) {
  const open = (event: MouseEvent) => {
    event.stopPropagation();
    openPage(
      reportUrl({
        tool: props.tool,
        status: props.status,
        note: props.note,
        checks: props.snapshot.checks?.[props.source],
        version: __APP_VERSION__,
        os: osName(navigator.userAgent),
      }),
    );
  };
  return (
    <button type="button" class={`report-link ${props.class ?? ""}`} onClick={open}>
      Report this problem
    </button>
  );
}
