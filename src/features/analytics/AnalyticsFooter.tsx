import type { Confidence } from "../../lib/types";

/** The Analytics tab's last line: how sure the figures are, and where they come from. */
export default function AnalyticsFooter(props: { confidence: Confidence }) {
  return (
    <footer class="analytics__footer">
      <span class="confidence-pill">
        <span class="confidence-pill__icon" aria-hidden="true">
          {props.confidence === "high" ? "✓" : "!"}
        </span>
        Confidence: {props.confidence}
      </span>
      <span>
        Limits: live from each provider. Tokens: Claude Code transcripts, Codex session logs, Cursor usage events,
        OpenCode and Antigravity conversation databases.
      </span>
    </footer>
  );
}
