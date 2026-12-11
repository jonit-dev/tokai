import { type Accessor, createMemo, For, type JSX, Show } from "solid-js";
import bronze from "../../assets/leagues/bronze.webp";
import gold from "../../assets/leagues/gold.webp";
import obsidian from "../../assets/leagues/obsidian.webp";
import platinum from "../../assets/leagues/platinum.webp";
import silver from "../../assets/leagues/silver.webp";
import tokenLegend from "../../assets/leagues/token-legend.webp";
import InfoTip from "../../components/InfoTip";
import { compact } from "../../lib/history";
import type { CardId } from "../../lib/layout";
import { readLeaderboard } from "../../lib/leaderboard";
import { BADGES, LEAGUES, type Leaderboard, type League, type WeekScore } from "../../lib/leaderboardScore";
import type { UsageHistory, UsageSnapshot } from "../../lib/types";
import "../../styles/live.css";
import "../../styles/leaderboard.css";
import { arc, G, polar } from "./BurnGauge";
import { cleanTip, fmt, guess, hitText, paceTip, scoreTip, shown, weekLabel } from "./leaderboardTips";

/**
 * Analytics → Leaderboard (PRD-004): the user's own weeks against each other. Every score shows its
 * formula and inputs on hover (F7); projected and estimated figures say so.
 */

export type Board = Leaderboard | null;

/**
 * The leaderboard while one of its cards shows. Its figures move slowly: a new score every
 * 5 minutes, not at each 30-second clock tick (which would also close an open tooltip).
 */
export function createLeaderboard(
  cards: Accessor<CardId[]>,
  history: Accessor<UsageHistory | null>,
  snapshot: Accessor<UsageSnapshot>,
  nowMs: Accessor<number>,
): Accessor<Board> {
  const slot = createMemo(() => Math.floor(nowMs() / 300_000));
  const shows = createMemo(() => cards().some((card) => card.startsWith("lb-")));
  return createMemo(() => (shows() ? readLeaderboard(history(), snapshot(), slot() * 300, localStorage) : null));
}

/** A score that explains itself on hover. */
export const Explained = (props: { value: number | null; tip: string; what: string; suffix?: string }) => (
  <InfoTip text={props.tip} label={`${props.what} ${fmt(props.value)}: how it is scored`}>
    {fmt(props.value)}
    {props.value === null ? "" : (props.suffix ?? "")}
  </InfoTip>
);

export function Card(props: {
  title: string;
  sub?: string;
  board: Board;
  class?: string;
  children: (b: Leaderboard) => JSX.Element;
}) {
  return (
    <section class={`card lb ${props.class ?? ""}`}>
      <h2 class="card__title">{props.title}</h2>
      <Show when={props.sub}>
        <p class="lb-sub">{props.sub}</p>
      </Show>
      <Show when={props.board} keyed fallback={<p class="chart-empty">Waiting for the token history.</p>}>
        {(b) => props.children(b)}
      </Show>
    </section>
  );
}

const CRESTS: Record<string, string> = {
  Bronze: bronze,
  Silver: silver,
  Gold: gold,
  Platinum: platinum,
  Obsidian: obsidian,
  "Token Legend": tokenLegend,
};

/** A league's badge art; a dimmed Bronze before the first ranked week. */
export function LeagueBadge(props: { name: string | null; size: number }) {
  return (
    <img
      class="lb-crest"
      data-league={props.name ?? "none"}
      src={CRESTS[props.name ?? "Bronze"] ?? bronze}
      width={props.size}
      height={props.size}
      alt=""
    />
  );
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "Platinum at a mean of 80 · 9 to go", and how far the mean is through the current league. */
function nextLeague(league: League | null): { text: string; pct: number } {
  if (!league) return { text: "A week ranks once it closes with requests on 2 days", pct: 0 };
  if (!league.next) return { text: "Top league", pct: 100 };
  const from = LEAGUES.find((l) => l.name === league.name)?.min ?? 0;
  const to = league.mean + league.next.gap;
  return {
    text: `${league.next.name} at a mean of ${to} · ${league.next.gap} to go`,
    pct: Math.round((100 * (league.mean - from)) / (to - from)),
  };
}

function Stat(props: { label: string; children: JSX.Element }) {
  return (
    <div>
      <div class="lb-stat__label">{props.label}</div>
      <div class="lb-stat">{props.children}</div>
    </div>
  );
}

function standingLine(b: Leaderboard, ranked: number, place: number | null): string {
  const head = b.league ? `${b.league.name} League · mean score ${b.league.mean}` : "Unranked";
  return place ? `${head} · this week ranks #${place} of ${ranked + 1}` : head;
}

export function Standing(props: { board: Board }) {
  return (
    <Card title="Your standing" board={props.board} class="lb-standing">
      {(b) => {
        const ranked = b.weeks.filter((w) => w.ranked).map((w) => w.score as number);
        const now = b.current?.score ?? null;
        const place = now === null ? null : ranked.filter((s) => s > now).length + 1;
        const next = nextLeague(b.league);
        return (
          <>
            <p class="lb-sub">{standingLine(b, ranked.length, place)}</p>
            <div class="lb-standing__head">
              <LeagueBadge name={b.league?.name ?? null} size={72} />
              <div>
                <div class="lb-standing__league">{b.league ? `${b.league.name} League` : "No league yet"}</div>
                <div class="lb-sub">
                  {b.xp.toLocaleString()} XP · {b.streak}-week streak{b.streak >= 2 ? " 🔥" : ""}
                </div>
              </div>
            </div>
            <div class="lb-progress__label">
              <span>{next.text}</span>
              <span>{next.pct}%</span>
            </div>
            <div class="lb-progress">
              <div class="lb-progress__fill" style={{ width: `${next.pct}%` }} />
            </div>
            <div class="lb-stats">
              <Stat label="This week">
                {b.current ? <Explained value={now} tip={scoreTip(b.current)} what="This week's score" /> : "–"}
              </Stat>
              <Stat label="Best week">{ranked.length ? Math.max(...ranked) : "–"}</Stat>
              <Stat label="Ranked weeks">{ranked.length}</Stat>
            </div>
            <div class="lb-chips">
              <For each={BADGES.filter((a) => b.earned[a.id])}>
                {(a) => (
                  <span class="lb-chip" title={a.rule}>
                    {a.name}
                    {b.earned[a.id] > 1 ? ` ×${b.earned[a.id]}` : ""}
                  </span>
                )}
              </For>
            </div>
          </>
        );
      }}
    </Card>
  );
}

function ShareRow(props: { label: string; value: JSX.Element; pct: number; color: string }) {
  return (
    <div class="lb-share">
      <div class="lb-share__head">
        <span class="lb-share__dot" style={{ background: props.color }} />
        <span class="lb-share__label">{props.label}</span>
        <span class="lb-share__value">{props.value}</span>
      </div>
      <div class="lb-share__bar">
        <div style={{ width: `${Math.max(0, Math.min(100, props.pct))}%`, background: props.color }} />
      </div>
    </div>
  );
}

const when = (w: WeekScore) => (w.current ? "this week" : weekLabel(w.inputs.start));

export function CleanCard(props: { board: Board; onCheckup: () => void }) {
  return (
    <Card title="Efficiency" sub="Clean share of Claude and Codex tokens" board={props.board}>
      {(b) => {
        const w = shown(b);
        if (!w) return <p class="chart-empty">No week with data yet.</p>;
        const clean = w.clean ?? 0;
        return (
          <>
            <Show
              when={w.clean !== null}
              fallback={<p class="chart-empty">No Claude or Codex tokens {when(w)}: Efficiency is left out.</p>}
            >
              <ShareRow
                label={`Outside leak sessions, ${when(w)}`}
                value={<Explained value={w.clean} suffix="%" tip={cleanTip(w)} what="Efficiency" />}
                pct={clean}
                color="var(--tokai-good)"
              />
              <ShareRow
                label={`In ${plural(w.inputs.leaks, "leak session")}`}
                value={`${100 - clean}%`}
                pct={100 - clean}
                color="var(--tokai-warn)"
              />
            </Show>
            <ShareRow
              label="Cache hit · stat only"
              value={hitText(w.inputs.cacheHit)}
              pct={(w.inputs.cacheHit ?? 0) * 100}
              color="var(--tokai-accent)"
            />
            <p class="lb-foot">
              {compact(w.inputs.tokens)} tokens {when(w)}. Tokens and cache hit never add to the score.{" "}
              <button class="lb-link" type="button" onClick={props.onCheckup}>
                Open Checkup
              </button>
            </p>
          </>
        );
      }}
    </Card>
  );
}

function BestTick(props: { f: number }) {
  const at = (r: number) => polar(props.f, r);
  return (
    <line class="gauge__ideal" x1={at(G.r - 13)[0]} y1={at(G.r - 13)[1]} x2={at(G.r + 13)[0]} y2={at(G.r + 13)[1]} />
  );
}

export function PaceCard(props: { board: Board }) {
  const tone = (p: number) => (p >= 80 ? "var(--tokai-good)" : p >= 50 ? "var(--tokai-warn)" : "var(--tokai-bad)");
  return (
    <Card title="Pace" sub="Quota used at each reset, less time locked out" board={props.board}>
      {(b) => {
        const w = shown(b);
        const p = w?.pace ?? null;
        if (!w || p === null) return <p class="chart-empty">No weekly limit has reset in a week with data yet.</p>;
        const paces = b.weeks.filter((x) => x.ranked && x.pace !== null).map((x) => x.pace as number);
        return (
          <>
            <div class="lb-gauge">
              <svg class="gauge__svg" viewBox={`0 0 ${G.w} ${G.h}`} role="img" aria-label={`Pace ${p} of 100`}>
                <path class="lb-gauge__track" d={arc(0, 1)} />
                <Show when={p > 0}>
                  <path class="lb-gauge__fill" d={arc(0, p / 100)} />
                </Show>
                <Show when={paces.length}>
                  <BestTick f={Math.max(...paces) / 100} />
                </Show>
              </svg>
              <div class="lb-gauge__value">
                <Explained value={p} tip={paceTip(w)} what="Pace" />
              </div>
            </div>
            <p class="lb-sub lb-center lb-gauge__caption">
              Pace score, {when(w)}
              {paces.length ? ` · tick = best week ${Math.max(...paces)}` : ""}
            </p>
            <div class="lb-pill" style={{ color: tone(p) }}>
              {plural(w.inputs.windows.length, "weekly limit")} reset {w.current ? "this week" : "that week"} ·{" "}
              {guess(w) || "read"}
            </div>
            <p class="lb-foot lb-center">100 means every weekly limit was fully used at its reset, never locked out.</p>
          </>
        );
      }}
    </Card>
  );
}
