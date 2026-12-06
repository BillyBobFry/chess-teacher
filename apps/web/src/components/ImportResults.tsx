import type { PlayerName, PlayerService } from "@chess-teacher/contract";
import { useMutation } from "@tanstack/react-query";
import { useId } from "react";
import { errorText } from "../api/errors.ts";
import { forgetNameMutation, rememberNameMutation } from "../api/queries.ts";
import {
  gameTitle,
  importSummary,
  isReady,
  outcomeText,
  problemText,
  type ImportOutcome,
  type ImportRow,
  type Ready,
  type Stage,
} from "../lib/import.ts";
import { hrefOf, navigate } from "../lib/router.ts";
import { m } from "../paraglide/messages.js";
import type { Locale } from "../paraglide/runtime.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { Link } from "../ui/Link.tsx";
import { ProgressBar } from "../ui/ProgressBar.tsx";

export function Analysing({
  stage,
  onStop,
}: {
  stage: Extract<Stage, { kind: "analysing" }>;
  onStop: () => void;
}) {
  const p = stage.progress;
  const games = stage.rows.filter((row) => row.chosen && row.game.ok).length;
  const where = p
    ? m.import_progress({ game: p.game, games: p.games, move: p.ply, moves: p.plies })
    : m.import_progress({ game: 1, games, move: 0, moves: 0 });
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 font-semibold tabular-nums" aria-hidden>
        {stage.stopping ? m.import_stopping() : where}
      </p>
      <ProgressBar value={p?.ply ?? 0} max={Math.max(1, p?.plies ?? 1)} label={where} />
      <p className="m-0 text-sm text-fg-muted">{m.import_progress_note()}</p>
      <Button className="self-start" onPress={onStop} isDisabled={stage.stopping}>
        {m.import_stop()}
      </Button>
    </div>
  );
}

export function Results({
  stage,
  remembered,
  locale,
  onRetry,
  onMore,
}: {
  stage: Extract<Stage, { kind: "done" }>;
  /** Names the imports remembered that weren't before. */
  remembered: PlayerName[];
  locale: Locale;
  onRetry: (targets: Ready[]) => void;
  onMore: () => void;
}) {
  const shown = stage.rows.filter((row) => !row.game.ok || stage.outcomes.has(row.number));
  const unreadable = stage.rows.filter((row) => !row.game.ok).length;
  const remaining = stage.rows
    .filter((row) =>
      ["failed", "unanalysed", "cancelled"].includes(stage.outcomes.get(row.number)?.kind ?? ""),
    )
    .filter(isReady);
  const saved = [...stage.outcomes.values()].some(
    (outcome) => outcome.kind === "imported" || outcome.kind === "already",
  );
  const summary = importSummary(stage.outcomes.values(), unreadable);
  return (
    <>
      <h2 tabIndex={-1}>{m.import_results_heading()}</h2>
      {/* The page's status region reads this out. */}
      {summary.map((line) => (
        <p key={line} className="my-1">
          {line}
        </p>
      ))}
      {remembered.map((name) => (
        <RememberedName key={`${name.service}:${name.name}`} name={name} />
      ))}
      <ol className="mt-4 mb-0 list-none border-b border-border p-0">
        {shown.map((row) => (
          <ResultRow key={row.number} row={row} outcome={stage.outcomes.get(row.number)} locale={locale} />
        ))}
      </ol>
      <div className="mt-4 flex flex-wrap gap-2">
        {saved && (
          <Button variant="primary" onPress={() => navigate({ page: "practice" })}>
            {m.import_practise()}
          </Button>
        )}
        {remaining.length > 0 && <Button onPress={() => onRetry(remaining)}>{m.import_retry()}</Button>}
        <Button onPress={onMore}>{m.import_more()}</Button>
        <Link variant="secondary" href={hrefOf({ page: "games" })}>
          {m.import_to_games()}
        </Link>
      </div>
    </>
  );
}

const REMEMBERED: Record<PlayerService, (name: { name: string }) => string> = {
  lichess: m.import_remembered_lichess,
  chesscom: m.import_remembered_chesscom,
  other: m.import_remembered_other,
};

const FORGOT: Record<PlayerService, (name: { name: string }) => string> = {
  lichess: m.import_forgot_lichess,
  chesscom: m.import_forgot_chesscom,
  other: m.import_forgot_other,
};

/**
 * A name the import remembered, in a quiet line, with Forget. Forgetting happens at once and
 * offers Undo (UX-15); the one button does both, so focus stays on it.
 */
function RememberedName({ name }: { name: PlayerName }) {
  const textId = useId();
  const forget = useMutation(forgetNameMutation);
  const undo = useMutation(rememberNameMutation);
  const forgotten = forget.isSuccess;
  const failed = forget.isError
    ? m.import_forget_failed({ reason: errorText(forget.error) })
    : undo.isError
      ? m.import_remember_failed({ reason: errorText(undo.error) })
      : null;
  const press = () => {
    if (forgotten) {
      undo.mutate(name, { onSuccess: () => forget.reset() });
    } else {
      undo.reset();
      forget.mutate(name);
    }
  };
  return (
    <>
      <p className="my-1 flex flex-wrap items-center gap-x-2 text-sm text-fg-muted">
        <span id={textId} aria-live="polite" className="[overflow-wrap:anywhere]">
          {(forgotten ? FORGOT : REMEMBERED)[name.service]({ name: name.name })}
        </span>
        {/* UX-23: the line is the link's 44px target. */}
        <Button
          variant="link"
          className="min-h-11 min-w-11"
          aria-describedby={textId}
          isPending={forget.isPending || undo.isPending}
          onPress={press}
        >
          {forgotten ? m.import_forget_undo() : m.import_forget()}
        </Button>
      </p>
      {failed && <Alert className="my-1">{failed}</Alert>}
    </>
  );
}

function ResultRow({
  row,
  outcome,
  locale,
}: {
  row: ImportRow;
  outcome: ImportOutcome | undefined;
  locale: Locale;
}) {
  const titleId = useId();
  const status = !row.game.ok
    ? problemText(row.game.problem, locale)
    : outcomeText(outcome ?? { kind: "cancelled" });
  const gameId = outcome?.kind === "imported" || outcome?.kind === "already" ? outcome.gameId : null;
  return (
    <li className="flex flex-col gap-1 border-t border-border py-3">
      <p id={titleId} className="m-0 font-semibold [overflow-wrap:anywhere]">
        {gameTitle(row)}
      </p>
      <p className={`m-0 text-sm ${row.game.ok && gameId ? "text-fg-muted" : "text-warning"}`}>{status}</p>
      {/* UX-23: on a line of its own, the link's target is the 44px line it sits on. */}
      {gameId && (
        <Link
          variant="link"
          className="min-h-11 self-start"
          aria-describedby={titleId}
          href={hrefOf({ page: "pastGame", id: gameId })}
        >
          {m.import_see_review()}
        </Link>
      )}
    </li>
  );
}
