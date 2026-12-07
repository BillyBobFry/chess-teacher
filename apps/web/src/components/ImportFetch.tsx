import { FETCH_COUNTS, USERNAME, type FetchCount, type FetchService } from "@chess-teacher/contract";
import { useState } from "react";
import { m } from "../paraglide/messages.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { RadioGroup } from "../ui/RadioGroup.tsx";
import { TextField } from "../ui/TextField.tsx";

/** What went wrong fetching: the username to fix (UX-20), or the site's answer (an alert). */
export type FetchProblem = { field: string } | { alert: string };

const USERNAME_LABEL: Record<FetchService, () => string> = {
  lichess: m.import_username_lichess,
  chesscom: m.import_username_chesscom,
};
const FETCH_WHAT: Record<FetchService, () => string> = {
  lichess: m.import_fetch_what_lichess,
  chesscom: m.import_fetch_what_chesscom,
};
export const FETCHING: Record<FetchService, () => string> = {
  lichess: m.import_fetching_lichess,
  chesscom: m.import_fetching_chesscom,
};

const countOptions = (counts: readonly FetchCount[]) =>
  counts.map((count) => ({ value: String(count), label: m.import_count_games({ count }) }));
const countOf = (value: string): FetchCount | undefined => FETCH_COUNTS.find((n) => String(n) === value);

/**
 * Fetching the player's most recent games from a site by their name there: what is fetched,
 * the username, how many, and Fetch; while fetching, Stop. The server does the asking.
 */
export function FetchForm({
  service,
  username,
  onUsernameChange,
  count,
  onCountChange,
  fetching,
  problem,
  onFetch,
  onStop,
}: {
  service: FetchService;
  username: string;
  onUsernameChange: (username: string) => void;
  count: FetchCount;
  onCountChange: (count: FetchCount) => void;
  fetching: boolean;
  problem: FetchProblem | null;
  onFetch: () => void;
  onStop: () => void;
}) {
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!fetching) onFetch();
      }}
    >
      <p className="m-0">{FETCH_WHAT[service]()}</p>
      <TextField
        className="max-w-[24ch]"
        label={USERNAME_LABEL[service]()}
        name="username"
        value={username}
        onChange={onUsernameChange}
        autoComplete="off"
        spellCheck="false"
        maxLength={USERNAME.max}
        errorMessage={problem && "field" in problem ? problem.field : undefined}
      />
      <RadioGroup
        label={m.import_count_label()}
        variant="segmented"
        value={String(count)}
        onChange={(value) => {
          const chosen = countOf(value);
          if (chosen) onCountChange(chosen);
        }}
        options={countOptions(FETCH_COUNTS)}
      />
      {problem && "alert" in problem && <Alert>{problem.alert}</Alert>}
      {fetching && (
        <p className="m-0 font-semibold" aria-hidden>
          {FETCHING[service]()}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" type="submit" isPending={fetching}>
          {m.import_fetch()}
        </Button>
        {fetching && <Button onPress={onStop}>{m.import_fetch_stop()}</Button>}
      </div>
    </form>
  );
}

/** Every game fetched was imported before: fetching more of them may reach older ones. */
export function FetchMore({
  counts,
  isDisabled,
  onFetchMore,
}: {
  counts: FetchCount[];
  isDisabled: boolean;
  onFetchMore: (count: FetchCount) => void;
}) {
  const [first] = counts;
  const [count, setCount] = useState<FetchCount | undefined>(first);
  return (
    <div className="mt-4 flex flex-col gap-3">
      <p className="m-0">{m.import_all_fetched_imported()}</p>
      <RadioGroup
        label={m.import_count_label()}
        variant="segmented"
        value={count === undefined ? null : String(count)}
        onChange={(value) => setCount(countOf(value))}
        options={countOptions(counts)}
        isDisabled={isDisabled}
      />
      <Button
        className="self-start"
        isDisabled={isDisabled}
        onPress={() => count !== undefined && onFetchMore(count)}
      >
        {m.import_fetch_more()}
      </Button>
    </div>
  );
}
