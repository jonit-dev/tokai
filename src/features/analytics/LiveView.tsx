import { createMemo, For, Show } from "solid-js";
import { liveLimits, projectAverage, projectWeekly, type Weekly, weeklyCurve } from "../../lib/burn";
import type { HourBucket, ProviderUsage, SourceId, UsageHistory } from "../../lib/types";
import ActiveAgents from "./ActiveAgents";
import AgentPeaks from "./AgentPeaks";
import BurnGauge from "./BurnGauge";
import { limitColor, limitName, when } from "./liveShared";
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
  // All sources keeps the weekly calendar: Cursor's month-long windows would squeeze every
  // weekly line into a quarter of the chart. They show with Cursor picked in the sidebar.
  const weeklies = createMemo(() =>
    props.providers.flatMap(liveLimits).filter((w) => props.source !== "all" || !w.meterOnly),
  );
  const nowSecs = () => props.now / 1000;
  const buckets = () => props.history?.buckets ?? [];
  return (
    <section class="card">
      <Show when={props.card === "burn"}>
        <BurnGauge weeklies={weeklies()} buckets={buckets()} now={nowSecs()} />
      </Show>
      <Show when={props.card === "weekly-quota"}>
        <WeeklyQuota weeklies={weeklies()} buckets={buckets()} now={nowSecs()} />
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

function WeeklyQuota(props: { weeklies: Weekly[]; buckets: HourBucket[]; now: number }) {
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
  const path = (points: [number, number][]) =>
    points.map(([t, pct], i) => `${i ? "L" : "M"}${x(t).toFixed(1)} ${y(pct).toFixed(1)}`).join(" ");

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
            {(line, i) => {
              const color = limitColor(props.weeklies, i());
              const used = line.weekly.limit.usedPercent;
              return (
                <g style={{ color }}>
                  <path
                    class="quota__even"
                    d={path([
                      [line.weekly.start, 0],
                      [line.weekly.end, 100],
                    ])}
                  />
                  <Show when={line.curve}>
                    {(curve) => <path class="quota__curve" d={path(curve().map((p) => [p.t, p.pct]))} />}
                  </Show>
                  <Show when={line.endAt}>
                    {(end) => (
                      <>
                        <path
                          class="quota__projection"
                          d={path([
                            [props.now, used],
                            [end(), line.endPct],
                          ])}
                        />
                        <line
                          class="quota__end"
                          x1={x(end())}
                          x2={x(end())}
                          y1={y(line.endPct) - 5}
                          y2={y(line.endPct) + 5}
                        />
                      </>
                    )}
                  </Show>
                  <circle class="quota__dot" cx={x(props.now)} cy={y(used)} r="4" />
                </g>
              );
            }}
          </For>
        </svg>
        <ul class="quota__legend">
          <For each={lines()}>
            {(line, i) => (
              <li>
                <span class="quota__swatch" style={{ background: limitColor(props.weeklies, i()) }} />
                <strong>{limitName(line.weekly)}</strong> {line.weekly.limit.usedPercent}% ·{" "}
                {line.runsOutAt ? `runs out ${when(line.runsOutAt)}` : `resets ${when(line.weekly.end)}`}
                <Show when={line.weekly.meterOnly}>
                  <span class="quota__note"> · estimated from the meter</span>
                </Show>
                <Show when={!line.curve && !line.weekly.meterOnly}>
                  <span class="quota__note"> · no measured tokens this week</span>
                </Show>
              </li>
            )}
          </For>
        </ul>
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
