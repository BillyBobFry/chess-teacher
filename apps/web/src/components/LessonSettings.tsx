import { LESSON_PACKS, type LessonPack } from "@chess-teacher/contract";
import { useMutation, useQuery } from "@tanstack/react-query";
import { playerSettingsQuery, progressQuery, savePlayerSettingsMutation } from "../api/queries.ts";
import { LESSON_PACK_COPY, lessonsByPack } from "../lib/lesson-packs.ts";
import { m } from "../paraglide/messages.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { Skeleton, SkeletonText } from "../ui/Skeleton.tsx";
import { Switch } from "../ui/Switch.tsx";

/** The list's box and a row's, shared with the skeleton so it comes at the same size. */
const LIST = "m-0 flex list-none flex-col gap-4 p-0";

/**
 * The kinds of lesson the player's games teach, one switch each, applied at once (UX-9, UX-56):
 * shown on at once and put back if the save fails (UX-10). A game keeps the kinds it started
 * with; progress and reviews keep every lesson already had.
 */
export function LessonSettings() {
  const settings = useQuery(playerSettingsQuery);
  // The counts are a nicety: without them (still loading, or failed) the rows show none.
  const progress = useQuery(progressQuery).data;
  const counts = progress ? lessonsByPack(progress) : null;
  const save = useMutation(savePlayerSettingsMutation);
  // A retry in flight shows as loading, not as the error it is retrying; a reread that failed
  // leaves the settings read before, which the switches still show.
  const loadFailed = settings.isError && !settings.isFetching && !settings.data;
  const disabled = settings.data?.disabledPacks ?? [];
  const toggle = (pack: LessonPack, on: boolean) =>
    save.mutate({
      disabledPacks: on ? disabled.filter((p) => p !== pack) : [...disabled.filter((p) => p !== pack), pack],
    });
  // The one the failed save was about: what it asked for is not what the switch shows.
  const failed = save.isError
    ? LESSON_PACKS.find((pack) => save.variables.disabledPacks.includes(pack) !== disabled.includes(pack))
    : undefined;

  return (
    <section className="max-w-xl">
      <h1>{m.lesson_settings_title()}</h1>
      <p className="muted max-w-[65ch]">{m.lesson_settings_intro()}</p>
      {loadFailed && (
        <Alert className="mb-4">
          {m.lesson_settings_load_error()}{" "}
          <Button variant="link" onPress={() => void settings.refetch()}>
            {m.games_retry()}
          </Button>
        </Alert>
      )}
      {!settings.data && !loadFailed && <LessonSettingsSkeleton />}
      {settings.data && (
        <>
          {failed && (
            <Alert className="mb-4">
              {m.lesson_settings_save_error({ lessons: LESSON_PACK_COPY[failed].label() })}
            </Alert>
          )}
          <ul className={LIST}>
            {LESSON_PACKS.map((pack) => (
              <li key={pack}>
                <Switch
                  isSelected={!disabled.includes(pack)}
                  onChange={(on) => toggle(pack, on)}
                  description={LESSON_PACK_COPY[pack].description()}
                  aside={
                    counts && (
                      <span className="text-sm text-fg-muted tabular-nums">
                        {m.lesson_settings_count({ count: counts[pack] })}
                      </span>
                    )
                  }
                >
                  {LESSON_PACK_COPY[pack].label()}
                </Switch>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function LessonSettingsSkeleton() {
  return (
    <Skeleton label={m.loading()}>
      <div className={LIST}>
        {LESSON_PACKS.map((pack) => (
          <div key={pack}>
            {/* The switch's 44px row, then its description's line. */}
            <SkeletonText className="my-[calc((2.75rem-1lh)/2)] w-48" />
            <SkeletonText className="w-4/5 ps-13" />
          </div>
        ))}
      </div>
    </Skeleton>
  );
}
