import { createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import AnalyticsTitlebarButtons from "../../components/AnalyticsTitlebarButtons";
import { ChartIcon, RefreshIcon } from "../../components/icons";
import { applyAnalyticsDisplay, bindAnalyticsDisplayKeys, loadAnalyticsDisplay } from "../../lib/analyticsDisplay";
import {
  ageText,
  byModel,
  cachedHistory,
  columns,
  getUsageHistory,
  inRange,
  type RangeKey,
  SOURCE_ORDER,
  sourceNotes,
  sum,
  weekGrid,
} from "../../lib/history";
import { type CardId, type Layout, pinnedAnalytics, RANGE_CARDS, readLayout, storeLayout } from "../../lib/layout";
import { TOOL_NAMES } from "../../lib/sessions";
import type { Appearance } from "../../lib/theme";
import type { AnalyticsSection, AnalyticsTab, SourceId, UsageHistory, UsageSnapshot } from "../../lib/types";
import { dragFromBar, prepareAnalyticsWindow } from "../../lib/windowMode";
import CheckupPane from "../checkup/CheckupPane";
import SettingsPane from "../settings/SettingsPane";
import { Board, type CardData, cardFor } from "./AnalyticsCards";
import AnalyticsSidebar from "./AnalyticsSidebar";
import SourcesPane from "./SourcesPane";

type ProviderSource = Exclude<SourceId, "all">;

type AnalyticsViewProps = {
  snapshot: UsageSnapshot;
  themeId: string;
  onThemeChange: (themeId: string) => void;
  appearance: Appearance;
  onAppearanceChange: (next: Appearance) => void;
  refreshing: boolean;
  refreshMs: number;
  refreshOptions: readonly { ms: number; label: string }[];
  onRefreshInterval: (ms: number) => void;
  /** Re-read limits now. */
  onRefresh: () => Promise<void>;
  onBackToPanel: () => void;
};

const RANGES: { id: RangeKey; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "7d", label: "7D" },
  { id: "30d", label: "30D" },
];

const NAMES: Record<ProviderSource, string> = TOOL_NAMES;

const HISTORY_REFRESH_MS = 5 * 60_000;

export default function AnalyticsView(props: AnalyticsViewProps) {
  const start = pinnedAnalytics();
  // Browser preview only: `?tab=sources` or `?tab=settings` opens that tab.
  const previewTab = new URLSearchParams(window.location.search).get("tab");
  const [tab, setTab] = createSignal<AnalyticsTab>(
    previewTab === "checkup" || previewTab === "sources" || previewTab === "settings" ? previewTab : start.tab,
  );
  const onAnalytics = () => tab() === "analytics";
  const [source, setSource] = createSignal<SourceId>("all");
  // Browser preview only: `?section=models` or `?section=limits` opens that view.
  const previewSection = new URLSearchParams(window.location.search).get("section");
  const [section, setSection] = createSignal<AnalyticsSection>(
    previewSection === "live" || previewSection === "models" || previewSection === "limits"
      ? previewSection
      : start.section,
  );
  // Which view and lane each card sits in (Settings → Layout moves them).
  const [layout, setLayout] = createSignal<Layout>(readLayout());
  function changeLayout(next: Layout) {
    setLayout(next);
    storeLayout(next);
  }
  const lanes = () => layout()[section()];
  const viewCards = createMemo(() => Object.values(lanes()).flat());
  /** The view shows token history, so it says when that was read. */
  const usesHistory = () => viewCards().some((card) => card !== "limits");
  const showsRange = () => viewCards().some((card) => RANGE_CARDS.has(card));
  const [range, setRange] = createSignal<RangeKey>("7d");
  // Open on the last read (this session's or a saved one) while a fresh read runs.
  const [history, setHistory] = createSignal<UsageHistory | null>(cachedHistory());
  const [reading, setReading] = createSignal(false);
  const [historyError, setHistoryError] = createSignal<string | null>(null);
  const [now, setNow] = createSignal(Date.now());
  const syncing = () => reading() || props.refreshing;

  /** Re-read limits and token history now. */
  function syncNow() {
    void Promise.all([props.onRefresh(), loadHistory()]);
  }

  async function loadHistory() {
    if (reading()) return;
    setReading(true);
    try {
      setHistory(await getUsageHistory());
      setHistoryError(null);
    } catch (err) {
      setHistoryError(String(err));
    } finally {
      setReading(false);
      setNow(Date.now());
    }
  }

  onMount(() => {
    void prepareAnalyticsWindow();
    void applyAnalyticsDisplay(loadAnalyticsDisplay());
    onCleanup(bindAnalyticsDisplayKeys());
    void loadHistory();
    const timer = window.setInterval(() => void loadHistory(), HISTORY_REFRESH_MS);
    // Keeps "Updated 3m ago" current.
    const clock = window.setInterval(() => setNow(Date.now()), 30_000);
    onCleanup(() => {
      window.clearInterval(timer);
      window.clearInterval(clock);
    });
  });

  const slice = createMemo(() => inRange(history()?.buckets ?? [], range(), source()));
  const totals = createMemo(() => sum(slice()));
  const cols = createMemo(() => columns(slice(), range()));
  const models = createMemo(() => byModel(slice()));
  const grid = createMemo(() => weekGrid(slice()));
  const shares = createMemo(() =>
    SOURCE_ORDER.map((s) => ({
      source: s,
      tokens: sum(slice().filter((b) => b.source === s)).tokens,
    })).filter((part) => part.tokens > 0),
  );
  const providers = createMemo(() =>
    props.snapshot.providers.filter((p) => (source() === "all" || p.source === source()) && p.status !== "not_set_up"),
  );
  const shownSources = createMemo(() => SOURCE_ORDER.filter((s) => source() === "all" || s === source()));
  const rangeText = () => (range() === "today" ? "today" : range() === "7d" ? "last 7 days" : "last 30 days");

  const cardData: CardData = {
    range,
    rangeText,
    totals,
    models,
    cols,
    shownSources,
    source,
    shares,
    grid,
    providers,
    history,
    now,
  };
  const renderCard = (card: CardId) => cardFor(card, cardData);

  return (
    <div class="analytics">
      <header class="analytics__topbar" onMouseDown={dragFromBar}>
        <div class="analytics__brand">
          <span class="analytics__brand-mark">
            <ChartIcon />
          </span>
          <span>tokai</span>
        </div>

        <nav class="analytics__nav" aria-label="Primary">
          <For each={["analytics", "checkup", "sources", "settings"] as AnalyticsTab[]}>
            {(id) => (
              <button
                class={`analytics__nav-btn${tab() === id ? " is-active" : ""}`}
                type="button"
                onClick={() => setTab(id)}
              >
                {id[0].toUpperCase() + id.slice(1)}
              </button>
            )}
          </For>
        </nav>

        <div class="analytics__topbar-end">
          <button class="analytics__back" type="button" onClick={props.onBackToPanel}>
            Back to panel
          </button>
          <AnalyticsTitlebarButtons />
        </div>
      </header>

      <div class="analytics__shell">
        <AnalyticsSidebar
          source={source()}
          section={section()}
          active={onAnalytics()}
          onSource={(id) => {
            setSource(id);
            setTab("analytics");
          }}
          onSection={(id) => {
            setSection(id);
            setTab("analytics");
          }}
        />

        <main class="analytics__main">
          <Show when={tab() === "analytics"}>
            <div class="analytics__header">
              <div>
                <h1 class="analytics__title">Usage Analytics</h1>
                <p class="analytics__subtitle">
                  Limits are live from each provider. Tokens are measured from the tools' own records.
                </p>
              </div>
              <div class="analytics__actions">
                <Show when={usesHistory() && history()}>
                  {(shown) => (
                    <span
                      class="sync-status"
                      role="status"
                      title={historyError() ? `Last sync failed: ${historyError()}` : undefined}
                    >
                      {reading()
                        ? `Loading analytics. Last update ${ageText(shown().readAt, now())}.`
                        : historyError()
                          ? `Sync failed. Last update ${ageText(shown().readAt, now())}.`
                          : `Updated ${ageText(shown().readAt, now())}${sourceNotes(shown().sources, NAMES, now())}`}
                    </span>
                  )}
                </Show>
                <button
                  class={`sync-btn${syncing() ? " is-syncing" : ""}`}
                  type="button"
                  disabled={syncing()}
                  onClick={syncNow}
                  title="Read limits and token history again now"
                >
                  <RefreshIcon />
                  {syncing() ? "Syncing" : "Sync"}
                </button>
                <Show when={showsRange()}>
                  <div class="range" role="group" aria-label="Range">
                    <For each={RANGES}>
                      {(item) => (
                        <button
                          class={`range__btn${range() === item.id ? " is-active" : ""}`}
                          type="button"
                          aria-pressed={range() === item.id}
                          onClick={() => setRange(item.id)}
                        >
                          {item.label}
                        </button>
                      )}
                    </For>
                  </div>
                </Show>
              </div>
            </div>

            <Show when={!history() && usesHistory()}>
              <p class="analytics__status" role="status">
                <Show
                  when={historyError()}
                  fallback={
                    <>
                      <span class="analytics__spinner" aria-hidden="true" />
                      Loading analytics. The first read scans every recent session once and can take a minute.
                    </>
                  }
                >
                  Could not read usage history. {historyError()}
                </Show>
              </p>
            </Show>

            <div class={`analytics__content${showsRange() && (reading() || !history()) ? " is-refreshing" : ""}`}>
              <Board lanes={lanes()} render={renderCard} />
              <Show when={!viewCards().length}>
                <p class="analytics__status">No cards in this view. Move cards here in Settings → Layout.</p>
              </Show>
            </div>

            <footer class="analytics__footer">
              <span class="confidence-pill">
                <span class="confidence-pill__icon" aria-hidden="true">
                  {props.snapshot.confidence === "high" ? "✓" : "!"}
                </span>
                Confidence: {props.snapshot.confidence}
              </span>
              <span>
                Limits: live from each provider. Tokens: Claude Code transcripts, Codex session logs, Cursor usage
                events, OpenCode and Antigravity conversation databases.
              </span>
            </footer>
          </Show>

          <Show when={tab() === "checkup"}>
            <CheckupPane history={history()} />
          </Show>

          <Show when={tab() === "sources"}>
            <SourcesPane
              snapshot={props.snapshot}
              history={history()}
              onCheckAgain={() => Promise.all([props.onRefresh(), loadHistory()]).then(() => undefined)}
            />
          </Show>

          <Show when={tab() === "settings"}>
            <SettingsPane
              themeId={props.themeId}
              onThemeChange={props.onThemeChange}
              appearance={props.appearance}
              onAppearanceChange={props.onAppearanceChange}
              refreshMs={props.refreshMs}
              refreshOptions={props.refreshOptions}
              onRefreshInterval={props.onRefreshInterval}
              layout={layout()}
              onLayoutChange={changeLayout}
            />
          </Show>
        </main>
      </div>
    </div>
  );
}
