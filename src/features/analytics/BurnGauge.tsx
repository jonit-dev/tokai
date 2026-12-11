import { createEffect, createMemo, createSignal, For, on, Show } from "solid-js";
import { burnAverage, burnNow, spanText, type Weekly } from "../../lib/burn";
import { compact } from "../../lib/history";
import type { HourBucket } from "../../lib/types";
import { HOUR, limitKey, limitName, when } from "./liveShared";

/** Analytics → Live's burn-rate gauge for one limit, picked from the drawn limits. */

export const G = { w: 240, h: 138, cx: 120, cy: 118, r: 92 };

/** A point on the gauge arc at `f` of the way from the left end (0) to the right end (1). */
export function polar(f: number, r: number): [number, number] {
  const angle = Math.PI * (1 - f);
  return [G.cx + r * Math.cos(angle), G.cy - r * Math.sin(angle)];
}

export function arc(from: number, to: number, r = G.r): string {
  const [x0, y0] = polar(from, r);
  const [x1, y1] = polar(to, r);
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export default function BurnGauge(props: { weeklies: Weekly[]; buckets: HourBucket[]; now: number }) {
  const [picked, setPicked] = createSignal<string | null>(null);
  // A pick lasts while the same limits are offered: another tool or All sources starts at its first limit.
  const offered = createMemo(() => props.weeklies.map(limitKey).join("|"));
  createEffect(on(offered, () => setPicked(null), { defer: true }));
  const weekly = createMemo(() => props.weeklies.find((w) => limitKey(w) === picked()) ?? props.weeklies[0] ?? null);
  const burn = createMemo(() => {
    const w = weekly();
    if (!w) return null;
    return w.meterOnly ? burnAverage(w, props.now) : burnNow(props.buckets, w, props.now);
  });
  const geometry = createMemo(() => {
    const b = burn();
    if (!b) return null;
    const max = Math.max(b.idealPct * 3, b.ratePct * 1.15, 0.01);
    const fill = Math.min(1, b.ratePct / max);
    return { fill, ideal: Math.min(1, b.idealPct / max) };
  });
  const tone = () => {
    const m = burn()?.multiple ?? 0;
    return m > 2 ? "var(--tokai-bad)" : m > 1 ? "var(--tokai-warn)" : "var(--tokai-good)";
  };
  const pct = (n: number) => (n >= 10 ? n.toFixed(1) : n.toFixed(2));

  return (
    <>
      <div class="live__head">
        <div>
          <h2 class="card__title">Burn rate</h2>
          <p class="live__sub">
            {weekly()?.meterOnly
              ? `${weekly()?.limit.label}, average since the window began · estimated from the meter`
              : "Weekly limit, last hour · estimated"}
          </p>
        </div>
        <Show when={props.weeklies.length > 1}>
          <select
            class="live__select"
            aria-label="Limit"
            value={weekly() ? limitKey(weekly()!) : undefined}
            onChange={(e) => setPicked(e.currentTarget.value)}
          >
            <For each={props.weeklies}>{(w) => <option value={limitKey(w)}>{limitName(w)}</option>}</For>
          </select>
        </Show>
      </div>
      <Show when={weekly()} fallback={<p class="chart-empty">No limit with a reset window to measure against.</p>}>
        {(w) => (
          <Show
            when={burn()}
            fallback={
              <p class="chart-empty">
                {w().limit.usedPercent >= 100
                  ? "Limit reached."
                  : w().meterOnly
                    ? "Nothing used in this window yet."
                    : "No measured tokens in this window yet, so the burn cannot be estimated."}
              </p>
            }
          >
            {(b) => (
              <div class="gauge">
                <svg
                  class="gauge__svg"
                  viewBox={`0 0 ${G.w} ${G.h}`}
                  role="img"
                  aria-label={`Estimated burn ${pct(b().ratePct)} percent per hour, ideal ${pct(b().idealPct)}`}
                >
                  <path class="gauge__track" d={arc(0, 1)} />
                  <Show when={geometry()!.fill > 0.004}>
                    <path class="gauge__fill" d={arc(0, geometry()!.fill)} style={{ stroke: tone() }} />
                  </Show>
                  <line
                    class="gauge__ideal"
                    x1={polar(geometry()!.ideal, G.r - 11)[0]}
                    y1={polar(geometry()!.ideal, G.r - 11)[1]}
                    x2={polar(geometry()!.ideal, G.r + 11)[0]}
                    y2={polar(geometry()!.ideal, G.r + 11)[1]}
                  />
                  <text
                    class="gauge__label"
                    x={polar(geometry()!.ideal, G.r + 17)[0]}
                    y={polar(geometry()!.ideal, G.r + 17)[1] + 3}
                    text-anchor={geometry()!.ideal < 0.4 ? "end" : geometry()!.ideal > 0.6 ? "start" : "middle"}
                  >
                    ideal
                  </text>
                  <line
                    class="gauge__needle"
                    x1={G.cx}
                    y1={G.cy}
                    x2={polar(geometry()!.fill, G.r - 16)[0]}
                    y2={polar(geometry()!.fill, G.r - 16)[1]}
                  />
                  <circle class="gauge__hub" cx={G.cx} cy={G.cy} r="5" />
                </svg>
                <div class="gauge__value">
                  {pct(b().ratePct)}
                  <span> %/h</span>
                </div>
                <div class="gauge__ideal-text">
                  ideal {pct(b().idealPct)} %/h
                  {b().tokensPerHour === null ? "" : ` · ${compact(b().tokensPerHour!)} tokens/h`}
                </div>
                <Show when={b().multiple !== null}>
                  <div class="gauge__pill" style={{ color: tone() }}>
                    {b().multiple! >= 10 ? Math.round(b().multiple!) : b().multiple!.toFixed(1)}× the sustainable pace
                  </div>
                </Show>
                <p class="gauge__foot">
                  <Show
                    when={w().meterOnly}
                    fallback={
                      <>
                        Ideal pace to the weekly reset {when(w().end)} ({spanText(b().hoursLeft * HOUR)} left). Scaled
                        from {w().limit.usedPercent}% used and the tokens measured this week.
                      </>
                    }
                  >
                    Ideal pace to the reset {when(w().end)} ({spanText(b().hoursLeft * HOUR)} left). The average of{" "}
                    {w().limit.usedPercent}% used over {spanText(props.now - w().start)}: {w().name} does not split its
                    tokens by limit, so this comes from the meter alone.
                  </Show>
                </p>
              </div>
            )}
          </Show>
        )}
      </Show>
    </>
  );
}
