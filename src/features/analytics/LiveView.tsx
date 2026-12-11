import { createMemo, For, Show } from "solid-js";
import { liveView, projectAverage, projectWeekly, type Weekly, weeklyCurve } from "../../lib/burn";
import type { HourBucket, ProviderUsage, SourceId, UsageHistory } from "../../lib/types";
import ActiveAgents from "./ActiveAgents";
import AgentPeaks from "./AgentPeaks";
import BurnGauge from "./BurnGauge";
import { limitColor, limitName, offChartText, overlaps, when, windowMates } from "./liveShared";
import "../../styles/live.css";

/** Most day lines the quota chart draws (a monthly plan spans a month). */
const MAX_DAYS = 31;
/** Most day labels under the quota chart; a month labels every few days. */
const MAX_DAY_LABELS = 10;

type LiveCardProps = {
  card: "burn" | "weekly-quota" | "active-agents" | "agent-peaks";
  providers: ProviderUsage[];
  history: UsageHistory | null;
  /** Milliseconds, ticks every 30 s. */
  now: number;
  /** The tool picked in the sidebar, or all. */
  source: SourceId;
};

/** One card of the live picture of the plan: burn-rate gauge, weekly quota chart, active agents or agent peaks. */
export default function LiveCard(props: LiveCardProps) {
  // All sources draws one weekly calendar; a monthly limit is named under it and stays in the burn picker.
  const view = createMemo(() => liveView(props.providers, props.source === "all"));
  const every = createMemo(() => liveView(props.providers, false).chart);
  const nowSecs = () => props.now / 1000;
  const buckets = () => props.history?.buckets ?? [];
  return (
    <section class="card">
      <Show when={props.card === "burn"}>
        <BurnGauge weeklies={every()} buckets={buckets()} now={nowSecs()} />
      </Show>
      <Show when={props.card === "weekly-quota"}>
        <WeeklyQuota weeklies={view().chart} offChart={view().offChart} buckets={buckets()} now={nowSecs()} />
      </Show>
      <Show when={props.card === "active-agents"}>
        <ActiveAgents source={props.source} now={props.now} />
      </Show>
      <Show when={props.card === "agent-peaks"}>
        <AgentPeaks activity={props.history?.activity ?? []} now={nowSecs()} />
      </Show>
    </section>
  );
}

// --- Weekly quota chart ---------------------------------------------------

const C = { w: 640, h: 260, l: 38, r: 14, t: 12, b: 28 };

type Line = {
  weekly: Weekly;
  curve: { t: number; pct: number }[] | null;
  endAt: number | null;
  endPct: number;
  runsOutAt: number | null;
};

/** A line's place among the lines drawn on the same pixels: `at` of `size`. */
type Place = { size: number; at: number };
const placeIn = (group: number[], i: number): Place => ({ size: group.length, at: group.indexOf(i) });

/** On a shared line each limit keeps every nth dash of `dash` px, `gap` px apart. */
const stripe = (place: Place, dash: number, gap: number) =>
  place.size > 1
    ? {
        "stroke-dasharray": `${dash} ${(dash + gap) * place.size - dash}`,
        "stroke-dashoffset": `${-(dash + gap) * place.at}`,
      }
    : undefined;

/** One limit on the chart: even pace, measured curve, projection with its end tick, and the dot at now. */
function QuotaLine(props: {
  line: Line;
  color: string;
  /** Among the limits on the very same line, and among those on the same window (one even-pace line). */
  shared: Place;
  mate: Place;
  now: number;
  x: (t: number) => number;
  y: (pct: number) => number;
}) {
  const used = () => props.line.weekly.limit.usedPercent;
  const path = (points: [number, number][]) =>
    points.map(([t, pct], i) => `${i ? "L" : "M"}${props.x(t).toFixed(1)} ${props.y(pct).toFixed(1)}`).join(" ");
  // A shared end tick is cut in slices, one per limit.
  const tickY = (slice: number) => props.y(props.line.endPct) - 5 + (10 * slice) / props.shared.size;
  return (
    <g style={{ color: props.color }}>
      <path
        class="quota__even"
        style={stripe(props.mate, 10, 0)}
        d={path([
          [props.line.weekly.start, 0],
          [props.line.weekly.end, 100],
        ])}
      />
      <Show when={props.line.curve}>
        {(curve) => <path class="quota__curve" d={path(curve().map((p) => [p.t, p.pct]))} />}
      </Show>
      <Show when={props.line.endAt}>
        {(end) => (
          <>
            <path
              class="quota__projection"
              style={stripe(props.shared, 5, 4)}
              d={path([
                [props.now, used()],
                [end(), props.line.endPct],
              ])}
            />
            <line
              class="quota__end"
              x1={props.x(end())}
              x2={props.x(end())}
              y1={tickY(props.shared.at)}
              y2={tickY(props.shared.at + 1)}
            />
          </>
        )}
      </Show>
      {/* The first limit on a point keeps the dot; each next one is a ring around it. */}
      <circle
        class={`quota__dot${props.shared.at > 0 ? " quota__dot--ring" : ""}`}
        cx={props.x(props.now)}
        cy={props.y(used())}
        r={4 + 3 * props.shared.at}
      />
    </g>
  );
}

function LegendRow(props: { line: Line; color: string; sharedWith: string[] }) {
  return (
    <li classList={{ "is-shared": props.sharedWith.length > 0 }}>
      <span class="quota__swatch" style={{ background: props.color }} />
      <strong>{limitName(props.line.weekly)}</strong> {props.line.weekly.limit.usedPercent}% ·{" "}
      {props.line.runsOutAt ? `runs out ${when(props.line.runsOutAt)}` : `resets ${when(props.line.weekly.end)}`}
      <Show when={props.line.weekly.meterOnly}>
        <span class="quota__note"> · estimated from the meter</span>
      </Show>
      <Show when={!props.line.curve && !props.line.weekly.meterOnly}>
        <span class="quota__note"> · no measured tokens this week</span>
      </Show>
      <Show when={props.sharedWith.length}>
        <span class="quota__note quota__note--shared"> · same line as {props.sharedWith.join(" and ")}</span>
      </Show>
    </li>
  );
}

function WeeklyQuota(props: { weeklies: Weekly[]; offChart: Weekly[]; buckets: HourBucket[]; now: number }) {
  const lines = createMemo<Line[]>(() =>
    props.weeklies.map((weekly) => {
      // Meter-only limits (Cursor's pools) share one token record: no curve, the meter's average.
      const projection = weekly.meterOnly
        ? projectAverage(weekly.limit, props.now)
        : projectWeekly(props.buckets, weekly, props.now);
      return {
        weekly,
        curve: weekly.meterOnly ? null : weeklyCurve(props.buckets, weekly, props.now),
        endAt: projection?.endAt ?? null,
        endPct: projection?.endPct ?? weekly.limit.usedPercent,
        runsOutAt: projection?.runsOutAt ?? null,
      };
    }),
  );
  // Limits drawn on the same pixels (two Cursor pools at 2%): striped in each color, and named in the legend.
  const groups = createMemo(() => overlaps(lines()));
  const mates = createMemo(() => windowMates(lines()));
  /** "Other models" beside a line of the same tool, "Codex" beside another tool's. */
  const sharedWith = (i: number) =>
    groups()
      [i].filter((j) => j !== i)
      .map((j) => {
        const [mine, other] = [lines()[i].weekly, lines()[j].weekly];
        return mine.source === other.source ? other.limit.label : limitName(other);
      });
  const span = createMemo(() => ({
    from: Math.min(...props.weeklies.map((w) => w.start)),
    to: Math.max(...props.weeklies.map((w) => w.end)),
  }));
  const x = (t: number) => C.l + ((t - span().from) / (span().to - span().from)) * (C.w - C.l - C.r);
  const y = (pct: number) => C.t + (1 - Math.min(100, Math.max(0, pct)) / 100) * (C.h - C.t - C.b);
  const days = createMemo(() => {
    const out: number[] = [];
    const d = new Date(span().from * 1000);
    d.setHours(24, 0, 0, 0);
    // A weekly chart spans about a week; the cap keeps a bad reset time
    // (milliseconds, or a stale window) from building a huge grid.
    for (; d.getTime() / 1000 < span().to && out.length < MAX_DAYS; d.setDate(d.getDate() + 1)) {
      out.push(d.getTime() / 1000);
    }
    return out;
  });
  const labelEvery = () => Math.ceil(days().length / MAX_DAY_LABELS);
  const dayLabel = (t: number) =>
    new Date(t * 1000).toLocaleDateString(undefined, { weekday: "short", day: "numeric" });

  return (
    <>
      <div class="live__head">
        <div>
          <h2 class="card__title">Quota</h2>
          <p class="live__sub">Each limit on one calendar and one 0–100% scale · estimated</p>
        </div>
      </div>
      <Show when={props.weeklies.length} fallback={<p class="chart-empty">No limits with a reset window to draw.</p>}>
        <svg
          class="quota"
          viewBox={`0 0 ${C.w} ${C.h}`}
          role="img"
          aria-label="Estimated quota used per limit, with the pace that would last to the reset and a projection"
        >
          <For each={[0, 25, 50, 75, 100]}>
            {(g) => (
              <>
                <line class="quota__grid" x1={C.l} x2={C.w - C.r} y1={y(g)} y2={y(g)} />
                <text class="quota__tick" x={C.l - 6} y={y(g) + 3.5} text-anchor="end">
                  {g}%
                </text>
              </>
            )}
          </For>
          <For each={days()}>
            {(t, i) => (
              <>
                <line class="quota__day" x1={x(t)} x2={x(t)} y1={C.t} y2={C.h - C.b} />
                <Show when={i() % labelEvery() === 0}>
                  <text class="quota__tick" x={x(t)} y={C.h - 9} text-anchor="middle">
                    {dayLabel(t)}
                  </text>
                </Show>
              </>
            )}
          </For>
          <line class="quota__now" x1={x(props.now)} x2={x(props.now)} y1={C.t} y2={C.h - C.b} />
          <For each={lines()}>
            {(line, i) => (
              <QuotaLine
                line={line}
                color={limitColor(props.weeklies, i())}
                shared={placeIn(groups()[i()], i())}
                mate={placeIn(mates()[i()], i())}
                now={props.now}
                x={x}
                y={y}
              />
            )}
          </For>
        </svg>
        <ul class="quota__legend">
          <For each={lines()}>
            {(line, i) => (
              <LegendRow line={line} color={limitColor(props.weeklies, i())} sharedWith={sharedWith(i())} />
            )}
          </For>
        </ul>
        <Show when={props.offChart.length}>
          <p class="quota__off">Longer windows are drawn on the tool's own view · {offChartText(props.offChart)}</p>
        </Show>
        <p class="quota__keys" aria-hidden="true">
          <span>
            <i class="quota__key quota__key--even" /> even pace
          </span>
          <Show when={lines().some((l) => l.curve)}>
            <span>
              <i class="quota__key quota__key--curve" /> estimated used
            </span>
          </Show>
          <span>
            <i class="quota__key quota__key--projection" />{" "}
            {lines().every((l) => l.weekly.meterOnly)
              ? "projection at the average so far"
              : lines().some((l) => l.weekly.meterOnly)
                ? "projection at the last 24 h (the average so far for meter-only limits)"
                : "projection at the last 24 h"}
          </span>
        </p>
      </Show>
    </>
  );
}
