import { type Accessor, For, type JSX, Show } from "solid-js";
import {
  type Column,
  compact,
  type ModelRow,
  modelName,
  type RangeKey,
  type sum,
  type weekGrid,
} from "../../lib/history";
import type { CardId, Lane } from "../../lib/layout";
import type { ProviderUsage, SourceId, UsageHistory } from "../../lib/types";
import "../../styles/layout.css";
import { ColumnChart, Heatmap, ModelsTable, ShareBar } from "./Charts";
import { LimitsList } from "./LimitsList";
import LiveCard from "./LiveView";

type ProviderSource = Exclude<SourceId, "all">;

export type CardData = {
  range: Accessor<RangeKey>;
  rangeText: Accessor<string>;
  totals: Accessor<ReturnType<typeof sum>>;
  models: Accessor<ModelRow[]>;
  cols: Accessor<Column[]>;
  shownSources: Accessor<ProviderSource[]>;
  source: Accessor<SourceId>;
  shares: Accessor<{ source: ProviderSource; tokens: number }[]>;
  grid: Accessor<ReturnType<typeof weekGrid>>;
  providers: Accessor<ProviderUsage[]>;
  history: Accessor<UsageHistory | null>;
  now: Accessor<number>;
};

/** One card, wherever the layout puts it. */
export function cardFor(card: CardId, d: CardData): JSX.Element {
  switch (card) {
    case "stats":
      return (
        <div class="stat-grid">
          <StatTile
            label={`Tokens, ${d.rangeText()}`}
            value={compact(d.totals().tokens)}
            detail="Input, output and cache writes"
          />
          <StatTile label="Requests" value={compact(d.totals().requests)} detail="Replies, turns and usage events" />
          <StatTile label="Cache reads" value={compact(d.totals().cacheRead)} detail="Context reused from cache" />
          <StatTile
            label="Top model"
            value={d.models()[0] ? modelName(d.models()[0].model) : "–"}
            detail={
              d.models()[0] && d.totals().tokens > 0
                ? `${Math.round((d.models()[0].tokens / d.totals().tokens) * 100)}% of tokens`
                : "No usage in this range"
            }
          />
        </div>
      );
    case "tokens":
      return (
        <section class="card">
          <h2 class="card__title">{d.range() === "today" ? "Tokens by hour" : "Tokens by day"}</h2>
          <ColumnChart cols={d.cols()} sources={d.shownSources()} />
        </section>
      );
    case "share":
      return (
        <Show when={d.source() === "all" && d.shares().length > 1}>
          <section class="card">
            <h2 class="card__title">Share of tokens</h2>
            <ShareBar parts={d.shares()} />
          </section>
        </Show>
      );
    case "top-models":
      return (
        <section class="card">
          <h2 class="card__title">Top models</h2>
          <ModelsTable rows={d.models().slice(0, 6)} total={d.totals().tokens} compactView />
        </section>
      );
    case "heatmap":
      return (
        <section class="card">
          <h2 class="card__title">When you work</h2>
          <Heatmap grid={d.grid()} />
        </section>
      );
    case "limits-now":
      return (
        <section class="card">
          <h2 class="card__title">Limits now</h2>
          <LimitsList providers={d.providers()} buckets={d.history()?.buckets} />
        </section>
      );
    case "models":
      return (
        <section class="card">
          <h2 class="card__title">Models, {d.rangeText()}</h2>
          <ModelsTable rows={d.models()} total={d.totals().tokens} />
        </section>
      );
    case "limits":
      return (
        <div class="limits-grid">
          <For each={d.providers()}>
            {(provider) => (
              <section class="card">
                <LimitsList providers={[provider]} buckets={d.history()?.buckets} />
              </section>
            )}
          </For>
          <Show when={!d.providers().length}>
            <p class="analytics__status">No connected provider for this source.</p>
          </Show>
        </div>
      );
    default:
      return <LiveCard card={card} providers={d.providers()} history={d.history()} now={d.now()} source={d.source()} />;
  }
}

/** A view's cards: full width on top, two columns (one when either is empty), full width below. */
export function Board(props: { lanes: Record<Lane, CardId[]>; render: (card: CardId) => JSX.Element }) {
  const split = () => props.lanes.left.length > 0 && props.lanes.right.length > 0;
  const lane = (cards: CardId[], extra = "") => (
    <Show when={cards.length}>
      <div class={`stack${extra}`}>
        <For each={cards}>{props.render}</For>
      </div>
    </Show>
  );
  return (
    <>
      {lane(props.lanes.top, " board__lane")}
      <Show when={props.lanes.left.length || props.lanes.right.length}>
        <div class={`analytics__body${split() ? "" : " analytics__body--single"}`}>
          {lane(props.lanes.left)}
          {lane(props.lanes.right)}
        </div>
      </Show>
      {lane(props.lanes.bottom, " board__lane")}
    </>
  );
}

function StatTile(props: { label: string; value: string; detail: string }) {
  return (
    <div class="card stat-tile">
      <div class="stat-tile__label">{props.label}</div>
      <div class="stat-tile__value">{props.value}</div>
      <div class="stat-tile__detail">{props.detail}</div>
    </div>
  );
}
