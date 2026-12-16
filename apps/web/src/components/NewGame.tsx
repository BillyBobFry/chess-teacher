import { OPPONENT_RATING } from "@chess-teacher/contract";
import { openingChoice, openingChoices, type Colour, type OpeningId } from "@chess-teacher/core";
import { useState } from "react";
import { moreOptionsSummary } from "../game/more-options.ts";
import { fittingOpening, type NewGameSettings } from "../game/new-game-settings.ts";
import { THINK_TIMES, type ThinkTime } from "../game/think-time.ts";
import type { NewGameOptions } from "../game/useGame.ts";
import { openingPageFor, useOpeningRegistry } from "../lib/opening-pages.ts";
import { openingText } from "../lib/openings.ts";
import { secondsText } from "../lib/seconds.ts";
import { hrefOf } from "../lib/router.ts";
import { m } from "../paraglide/messages.js";
import { Button } from "../ui/Button.tsx";
import { Checkbox } from "../ui/Checkbox.tsx";
import { DisclosureSection } from "../ui/Disclosure.tsx";
import { RadioGroup } from "../ui/RadioGroup.tsx";
import { Select } from "../ui/Select.tsx";
import { Slider } from "../ui/Slider.tsx";
import { NewTabLink } from "./NewTabLink.tsx";

/**
 * What an opponent at this rating plays like, in words a new player can judge; in a test game,
 * without the levelling up to punish a mistake, which it never does there.
 */
function playsLike(rating: number, punish: boolean): string {
  if (rating < 800) return punish ? m.new_game_rating_new() : m.new_game_rating_new_test();
  if (rating < 1100) return punish ? m.new_game_rating_basics() : m.new_game_rating_basics_test();
  if (rating < 1400) return punish ? m.new_game_rating_regular() : m.new_game_rating_regular_test();
  if (rating < 1700) return punish ? m.new_game_rating_strong() : m.new_game_rating_strong_test();
  return punish ? m.new_game_rating_club() : m.new_game_rating_club_test();
}

const NO_OPENING = "none";

/**
 * The think times, as the options of a choice, whose values are text. Shown short to fit in a row,
 * and named as shown (WCAG 2.5.3, label in name), so voice control finds the option by what it
 * says: a screen reader may read "5s" as "5 S", but the choice's label says what the number is.
 */
const THINK_TIME_OPTIONS = THINK_TIMES.map((t) => ({
  value: String(t),
  time: t,
  label: () => (t === 0 ? m.new_game_think_time_off() : secondsText(t)),
}));

interface OpeningOption {
  value: OpeningId | typeof NO_OPENING;
  label: string;
  description: string;
}

/**
 * The openings to offer the player of `colour`, after starting from the first move. An opening
 * is for one colour, so a random colour has none: it's drawn only once the game starts.
 */
export function openingOptions(colour: Colour | "random"): OpeningOption[] {
  const none: OpeningOption = {
    value: NO_OPENING,
    label: m.new_game_opening_none(),
    description: m.new_game_opening_none_idea(),
  };
  if (colour === "random") return [none];
  return [
    none,
    ...openingChoices(colour).flatMap((c) => {
      const text = openingText(c.id);
      return text ? [{ value: c.id, label: text.name, description: text.idea }] : [];
    }),
  ];
}

/**
 * The game the form starts, and the choices remembered for the next one (UX-18). A test game
 * warns of nothing, so it starts without warnings, but the player's choice of them is kept.
 */
export function newGameStart(choices: NewGameSettings & { punish: boolean }): {
  game: NewGameOptions;
  remembered: NewGameSettings;
} {
  const { punish, ...remembered } = choices;
  return {
    game: { ...remembered, easy: remembered.easy && punish, mode: punish ? "standard" : "test" },
    remembered,
  };
}

export function NewGame({
  onStart,
  busy,
  initial,
}: {
  onStart: (start: ReturnType<typeof newGameStart>) => void;
  busy: boolean;
  /** The choices the player made last time (UX-18). */
  initial: NewGameSettings;
}) {
  const [colour, setColour] = useState(initial.colour);
  const [rating, setRating] = useState(initial.opponentRating);
  const [easy, setEasy] = useState(initial.easy);
  const [thinkTime, setThinkTime] = useState<ThinkTime>(initial.thinkTime);
  // Not among the choices remembered (`initial`): every new game punishes until it's turned off.
  const [punish, setPunish] = useState(true);
  // Kept while the colour changes, so going back to that colour finds it chosen again.
  const [chosenOpening, setOpening] = useState<OpeningId | null>(initial.openingChoice);
  const choiceId = fittingOpening(chosenOpening, colour);
  const options = openingOptions(colour);
  const idea = options.find((o) => o.value === (choiceId ?? NO_OPENING))?.description ?? "";
  const choice = choiceId === null ? undefined : openingChoice(choiceId);
  const registry = useOpeningRegistry();
  const page = choice && openingPageFor(registry, choice.name);
  const choices = { colour, opponentRating: rating, easy, openingChoice: choiceId, thinkTime, punish };

  return (
    <section className="new-game">
      <h1>{m.new_game_title()}</h1>
      <p className="muted">{m.new_game_intro()}</p>

      <RadioGroup
        className="my-6"
        variant="segmented"
        label={m.new_game_play_as()}
        value={colour}
        onChange={setColour}
        options={[
          { value: "w", label: m.colour_white() },
          { value: "b", label: m.colour_black() },
          { value: "random", label: m.colour_random() },
        ]}
      />

      <Slider
        className="my-6"
        label={m.new_game_rating()}
        value={rating}
        onChange={setRating}
        minValue={OPPONENT_RATING.min}
        maxValue={OPPONENT_RATING.max}
        step={OPPONENT_RATING.step}
        // Ratings are written 1100, never 1,100.
        formatOptions={{ useGrouping: false }}
        description={playsLike(rating, punish)}
      />

      {/* Closed on every visit, whatever was chosen last time: the summary says what differs. */}
      <DisclosureSection className="-mx-1 mb-7" title={moreOptionsSummary(choices)}>
        <Select
          className="mt-2 mb-6"
          label={m.new_game_opening()}
          value={choiceId ?? NO_OPENING}
          onChange={(id) => setOpening(id === NO_OPENING ? null : id)}
          options={options}
          isDisabled={colour === "random"}
          description={
            colour === "random" ? (
              m.new_game_opening_random()
            ) : choice ? (
              <>
                {idea}
                {/*
                 * Read more on its own line, which is there for any opening chosen: whether it has a
                 * page is known only once the registry loads (the names it matches are in its files),
                 * so the line is kept empty till then and nothing under it moves (UX-23's target
                 * included). In a new tab, so the choices made here stay as they are.
                 */}
                <span className="flex min-h-lh pointer-coarse:min-h-11">
                  {page && (
                    <NewTabLink href={hrefOf({ page: "opening", id: page.id })}>
                      {m.new_game_opening_read_more()}
                    </NewTabLink>
                  )}
                </span>
              </>
            ) : (
              idea
            )
          }
        />

        <RadioGroup
          className="my-6"
          variant="segmented"
          label={m.new_game_think_time()}
          description={m.new_game_think_time_help()}
          value={String(thinkTime)}
          onChange={(value) => {
            const picked = THINK_TIME_OPTIONS.find((o) => o.value === value);
            if (picked) setThinkTime(picked.time);
          }}
          options={THINK_TIME_OPTIONS.map((o) => ({ value: o.value, label: o.label() }))}
        />

        <Checkbox
          className="mt-4"
          isSelected={punish}
          onChange={setPunish}
          description={m.new_game_punish_help()}
        >
          {m.new_game_punish()}
        </Checkbox>

        {/* A test game warns of nothing, as its help just above says. */}
        <Checkbox className="mt-2 mb-4" isSelected={easy && punish} isDisabled={!punish} onChange={setEasy}>
          {m.new_game_warn()}
        </Checkbox>
      </DisclosureSection>

      <Button variant="primary" size="large" isDisabled={busy} onPress={() => onStart(newGameStart(choices))}>
        {busy ? m.busy_engine() : m.new_game_start()}
      </Button>
    </section>
  );
}
