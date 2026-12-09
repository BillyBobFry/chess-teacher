import type { PrincipleGame, PrincipleSource } from "@chess-teacher/contract";
import type { Lesson } from "@chess-teacher/core";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { principleQuery } from "../api/queries.ts";
import { principleCopy } from "../lib/principles.ts";
import { gameDate, gameFacts } from "../lib/result.ts";
import { goBackTo, hrefOf } from "../lib/router.ts";
import { m } from "../paraglide/messages.js";
import { getLocale } from "../paraglide/runtime.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { DisclosureGroup, type Key } from "../ui/Disclosure.tsx";
import { Link } from "../ui/Link.tsx";
import { Skeleton, SkeletonText } from "../ui/Skeleton.tsx";
import { LessonRow, LessonRowSkeleton } from "./LessonRow.tsx";
import { PrincipleStats } from "./Progress.tsx";

/** A lesson's key in the page's one disclosure group: lesson ids are only unique within a game. */
const keyOf = (gameId: string, lessonId: number) => `${gameId}:${lessonId}`;

/**
 * One principle from the progress page: how the player is doing with it, and every
 * lesson on it across their recent games, newest game first, each opening in place as in a
 * review, so they can be read side by side.
 */
export function Principle({ source, id }: { source: PrincipleSource; id: string }) {
  const locale = getLocale();
  const { data, isError, isFetching, refetch } = useQuery(principleQuery(source, id));
  // A rule's title comes with its counts.
  const copy = principleCopy({ source, id, title: data?.progress?.title }, locale);
  // A retry in flight shows as loading, not as the error it is retrying.
  const error = isError && !isFetching;
  const [open, setOpen] = useState<Key | null>(null);
  const retry = () => void refetch();

  return (
    <section>
      <Button variant="link" className="mb-3" onPress={() => goBackTo({ page: "progress" })}>
        {m.progress_back()}
      </Button>
      {/* A rule's title comes with its data: until then a bar holds the heading's line (UX-27). */}
      {copy ? (
        <h1>{copy.title}</h1>
      ) : (
        !data &&
        !error && (
          <div aria-hidden>
            <SkeletonText className="my-[0.67em] w-1/2 text-[2em]" />
          </div>
        )
      )}
      {copy?.text && <p className="max-w-[65ch] font-serif text-read">{copy.text}</p>}
      {data?.progress && (
        <p className="mb-4">
          <PrincipleStats progress={data.progress} games={data.games} />
        </p>
      )}
      {error && (
        <Alert className="mb-4">
          {m.principle_error()}{" "}
          <Button variant="link" onPress={retry}>
            {m.games_retry()}
          </Button>
        </Alert>
      )}
      {!data && !error && <PrincipleSkeleton />}
      {data?.occurrences.length === 0 && <p className="max-w-[65ch] text-fg-muted">{m.principle_empty()}</p>}
      {data && data.occurrences.length > 0 && (
        <DisclosureGroup expanded={open} onExpandedChange={setOpen}>
          {data.occurrences.map((g) => (
            <GameLessons key={g.game.id} occurrence={g} open={open} />
          ))}
        </DisclosureGroup>
      )}
    </section>
  );
}

/** The section's top margin and heading row, shared with the skeleton. */
const GAME_SECTION = "mt-6";
const GAME_HEADING = "flex flex-wrap items-baseline justify-between gap-x-4";
/** The line of a game's facts under its heading, and its list's top rule. */
const GAME_FACTS = "mt-0 mb-2 text-sm";
const GAME_LIST = "m-0 list-none border-t border-border p-0";

/**
 * The principle's stats and lessons on their way (UX-27): the line of stats, then two games, each
 * its date and link, its facts and a lesson's row or two.
 */
function PrincipleSkeleton() {
  return (
    <Skeleton label={m.loading()}>
      {/* The stats' paragraph: its margins, and a line of small text. */}
      <SkeletonText className="mt-4 mb-4 w-1/2 text-sm" />
      {[2, 1].map((lessons) => (
        <div key={lessons} className={GAME_SECTION}>
          <div className={GAME_HEADING}>
            <SkeletonText className="w-40" />
            <SkeletonText className="w-24" />
          </div>
          <SkeletonText className={`${GAME_FACTS} w-3/5`} />
          <div className={GAME_LIST}>
            {Array.from({ length: lessons }, (_, i) => (
              <LessonRowSkeleton key={i} />
            ))}
          </div>
        </div>
      ))}
    </Skeleton>
  );
}

/** One game's lessons on the principle, under what the player will remember it by. */
function GameLessons({
  occurrence: { game, lessons },
  open,
}: {
  occurrence: PrincipleGame;
  open: Key | null;
}) {
  const locale = getLocale();
  const headingId = useId();
  // The game's review opens on the lesson open here, or else on its first lesson on this.
  const target = lessons.find((l) => open === keyOf(game.id, l.lesson.id)) ?? lessons[0];
  return (
    <section className={GAME_SECTION}>
      <div className={GAME_HEADING}>
        <h2 id={headingId} className="m-0 text-base font-semibold">
          {game.finished ? gameDate(game, locale) : m.principle_current_game()}
        </h2>
        {/* Only one game is ever unfinished: the one being played, which has no review yet. */}
        <Link
          variant="link"
          aria-describedby={headingId}
          href={
            game.finished
              ? hrefOf({ page: "pastGame", id: game.id, lesson: target?.lesson.id })
              : hrefOf({ page: "play" })
          }
        >
          {game.finished ? m.principle_whole_game() : m.principle_go_to_game()}
        </Link>
      </div>
      <p className={`${GAME_FACTS} text-fg-muted`}>{gameFacts(game).join(" · ")}</p>
      <ol className={GAME_LIST}>
        {lessons.map(({ lesson, played, onGameLine }) => {
          const key = keyOf(game.id, lesson.id);
          return (
            <li key={key}>
              <LessonRow
                id={key}
                // The server sends the core's Lesson, brought up to date (see the contract).
                lesson={lesson as Lesson}
                source={game.source}
                mode={game.mode}
                played={played}
                gameId={game.id}
                open={open === key}
                note={onGameLine ? null : m.principle_earlier_try()}
                // The server sends the lesson, not how the opponent chose its moves: the game's
                // review says that.
                fullStrength={null}
              />
            </li>
          );
        })}
      </ol>
    </section>
  );
}
