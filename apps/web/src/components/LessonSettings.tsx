import { LESSON_RULES, type LessonRule } from "@chess-teacher/contract";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useId, type ReactNode } from "react";
import { playerSettingsQuery, progressQuery, savePlayerSettingsMutation } from "../api/queries.ts";
import { LESSON_COPY, LESSON_GROUPS, lessonsByRule } from "../lib/lesson-rules.ts";
import { m } from "../paraglide/messages.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { Skeleton, SkeletonText } from "../ui/Skeleton.tsx";
import { Switch } from "../ui/Switch.tsx";

/** The boxes of the groups, their headings and their lists, shared with the skeleton so it comes at the same size. */
const GROUPS = "flex flex-col gap-8";
const HEADING = "m-0 mb-4 text-xl";
const LIST = "m-0 flex list-none flex-col gap-4 p-0";

/**
 * The lessons the player's games teach, one switch each under a heading for their kind, applied
 * at once (UX-9, UX-56): shown on at once and put back if the save fails (UX-10). A game keeps
 * the lessons it started with; progress and reviews keep every lesson already had.
 */
export function LessonSettings() {
  const settings = useQuery(playerSettingsQuery);
  // The counts are a nicety: without them (still loading, or failed) the rows show none.
  const progress = useQuery(progressQuery).data;
  const counts = progress ? lessonsByRule(progress) : null;
  const save = useMutation(savePlayerSettingsMutation);
  // A retry in flight shows as loading, not as the error it is retrying; a reread that failed
  // leaves the settings read before, which the switches still show.
  const loadFailed = settings.isError && !settings.isFetching && !settings.data;
  const disabled = settings.data?.disabledRules ?? [];
  const toggle = (rule: LessonRule, on: boolean) =>
    save.mutate({
      disabledRules: on ? disabled.filter((r) => r !== rule) : [...disabled.filter((r) => r !== rule), rule],
    });
  // The one the failed save was about: what it asked for is not what the switch shows.
  const failed = save.isError
    ? LESSON_RULES.find((rule) => save.variables.disabledRules.includes(rule) !== disabled.includes(rule))
    : undefined;

  return (
    // The margin keeps Back, which comes after the list, from sitting flush under its last switch.
    <section className="mb-8 max-w-xl">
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
              {m.lesson_settings_save_error({ lessons: LESSON_COPY[failed].label() })}
            </Alert>
          )}
          <div className={GROUPS}>
            {LESSON_GROUPS.map((group) => (
              <LessonGroup key={group.rules.join()} title={group.label()}>
                {group.rules.map((rule) => (
                  <li key={rule}>
                    <Switch
                      isSelected={!disabled.includes(rule)}
                      onChange={(on) => toggle(rule, on)}
                      description={LESSON_COPY[rule].description()}
                      aside={
                        counts && (
                          <span className="text-sm text-fg-muted tabular-nums">
                            {m.lesson_settings_count({ count: counts[rule] })}
                          </span>
                        )
                      }
                    >
                      {LESSON_COPY[rule].label()}
                    </Switch>
                  </li>
                ))}
              </LessonGroup>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

/** One kind's lessons, a region named by its heading. */
function LessonGroup({ title, children }: { title: string; children: ReactNode }) {
  const heading = useId();
  return (
    <section aria-labelledby={heading}>
      <h2 id={heading} className={HEADING}>
        {title}
      </h2>
      <ul className={LIST}>{children}</ul>
    </section>
  );
}

function LessonSettingsSkeleton() {
  return (
    <Skeleton label={m.loading()}>
      <div className={GROUPS}>
        {LESSON_GROUPS.map((group) => (
          <div key={group.rules.join()}>
            <SkeletonText className={`${HEADING} w-32`} />
            <div className={LIST}>
              {group.rules.map((rule) => (
                <div key={rule}>
                  {/* The switch's 44px row, then its description's line. */}
                  <SkeletonText className="my-[calc((2.75rem-1lh)/2)] w-48" />
                  <SkeletonText className="w-4/5 ps-13" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Skeleton>
  );
}
