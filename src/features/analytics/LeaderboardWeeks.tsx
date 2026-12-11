import { For, Show } from "solid-js";
import { compact } from "../../lib/history";
import { BADGES, type BadgeId, type Leaderboard, leagueFor, type WeekScore } from "../../lib/leaderboardScore";
import { type Board, Card, Explained, LeagueBadge } from "./Leaderboard";
import { cleanTip, hitText, paceTip, rowNote, scoreTip, weekLabel } from "./leaderboardTips";

/** Analytics → Leaderboard's ranked table of weeks and its achievements (PRD-004). */

type Row = { week: WeekScore; rank: number | null };

/** Scored weeks by score (this week at its projected place), then rest weeks, newest first. */
function rows(b: Leaderboard): Row[] {
  const scored = b.weeks
    .filter((w) => w.ranked || (w.current && w.score !== null))
    .sort((x, y) => (y.score as number) - (x.score as number) || y.inputs.start - x.inputs.start);
  const rest = b.weeks.filter((w) => !scored.includes(w) && (w.current || w.inputs.activeDays > 0)).reverse();
  return [...scored.map((week, i) => ({ week, rank: i + 1 })), ...rest.map((week) => ({ week, rank: null }))];
}

const MEDALS = ["🥇", "🥈", "🥉"];
const badgeOf = (id: BadgeId) => BADGES.find((a) => a.id === id);

function WeekRow(props: Row) {
  const w = props.week;
  const league = w.score === null || !(w.ranked || w.current) ? null : leagueFor(w.score).name;
  return (
    <tr class={w.current ? "is-current" : w.ranked ? "" : "is-rest"}>
      <td class="lb-rank">{props.rank === null ? "–" : (MEDALS[props.rank - 1] ?? `#${props.rank}`)}</td>
      <td>
        {weekLabel(w.inputs.start)}
        <span class="lb-note">{rowNote(w)}</span>
      </td>
      <td>
        <Show when={league} fallback={<span class="lb-note">–</span>}>
          {(name) => (
            <span class="lb-league-pill" data-league={name()}>
              <LeagueBadge name={name()} size={18} />
              {name()}
            </span>
          )}
        </Show>
      </td>
      <td class="num lb-score">
        <Explained value={w.score} tip={scoreTip(w)} what="Score" />
      </td>
      <td class="num">
        <Explained value={w.pace} tip={paceTip(w)} what="Pace" /> ·{" "}
        <Explained value={w.clean} tip={cleanTip(w)} what="Efficiency" />
      </td>
      <td class="num">
        {compact(w.inputs.tokens)} · {hitText(w.inputs.cacheHit)}
      </td>
      <td class="num">{w.ranked || w.current ? `${((w.score ?? 0) * 10).toLocaleString()} XP` : "–"}</td>
      <td>
        <span class="lb-chips">
          <For each={w.badges}>{(id) => <span class="lb-chip">{badgeOf(id)?.name}</span>}</For>
        </span>
      </td>
    </tr>
  );
}

export function WeeksTable(props: { board: Board }) {
  return (
    <Card title="Your weeks" sub="Every week against your others, by score" board={props.board} class="lb-weeks">
      {(b) => (
        <table class="lb-table">
          <thead>
            <tr>
              <th>Rank</th>
              <th>Week</th>
              <th>League</th>
              <th class="num">Score</th>
              <th class="num">Pace · Efficiency</th>
              <th class="num">Tokens · Cache hit</th>
              <th class="num">XP</th>
              <th>Achievements</th>
            </tr>
          </thead>
          <tbody>
            <For each={rows(b)}>{(row) => <WeekRow week={row.week} rank={row.rank} />}</For>
          </tbody>
        </table>
      )}
    </Card>
  );
}

export function Achievements(props: { board: Board }) {
  return (
    <Card title="Achievements" board={props.board}>
      {(b) => (
        <ul class="lb-achievements">
          <For each={BADGES}>
            {(a) => (
              <li class={b.earned[a.id] ? "is-earned" : ""}>
                <span class="lb-glyph" aria-hidden="true">
                  {a.glyph}
                </span>
                <div class="lb-ach__name">{a.name}</div>
                <div class="lb-note">{a.rule}</div>
                <span class="lb-ach__count">{b.earned[a.id] ? `Earned ×${b.earned[a.id]}` : "Locked"}</span>
              </li>
            )}
          </For>
        </ul>
      )}
    </Card>
  );
}
