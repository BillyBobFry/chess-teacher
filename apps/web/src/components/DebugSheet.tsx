import { useQuery } from "@tanstack/react-query";
import { gameDebugQuery } from "../api/queries.ts";
import { copyDebugText, debugEntries, debugText } from "../lib/debug-sheet.ts";
import type { Toast } from "../lib/game-actions.ts";
import { m } from "../paraglide/messages.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { Disclosure } from "../ui/Disclosure.tsx";
import { FullSheet } from "../ui/Sheet.tsx";

/** Copied from a press, while it is handled, as Safari's clipboard asks. */
const copy = (text: string, toast: Toast) =>
  void copyDebugText(text, {
    clipboard: navigator.clipboard,
    ClipboardItem: typeof ClipboardItem === "undefined" ? null : ClipboardItem,
    toast,
  });

const PRE = "m-0 font-mono text-sm break-words whitespace-pre-wrap";

/**
 * A game's debug sheet, for an operator on DEBUG_USER_IDS (`me.canDebug`) diagnosing the coach:
 * the game's lessons and its calls to the model, newest first, each copied on its own or all at
 * once, to paste to an assistant. Over the whole screen, so on a phone nothing is below the board.
 * Read again each time it opens. Its entries are a transcript, in English (`debug-sheet.ts`).
 */
export function DebugSheet({
  gameId,
  isOpen,
  onClose,
  toast,
}: {
  gameId: string;
  isOpen: boolean;
  onClose: () => void;
  toast: Toast;
}) {
  const sheet = useQuery({ ...gameDebugQuery(gameId), enabled: isOpen });
  const data = sheet.data ?? null;
  const entries = data ? debugEntries(data) : [];
  return (
    <FullSheet
      label={m.debug_title()}
      isOpen={isOpen}
      onOpenChange={(open) => !open && onClose()}
      header={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="m-0 text-lg font-bold">{m.debug_title()}</h2>
          <div className="flex gap-2">
            <Button
              variant="primary"
              isDisabled={!data}
              onPress={() => data && copy(debugText(data, new Date()), toast)}
            >
              {m.debug_copy_all()}
            </Button>
            <Button onPress={onClose}>{m.debug_close()}</Button>
          </div>
        </div>
      }
    >
      {sheet.isPending && <p className="m-0 text-fg-muted">{m.debug_loading()}</p>}
      {sheet.isError && (
        <Alert>
          {m.debug_failed()}{" "}
          <Button variant="link" onPress={() => void sheet.refetch()}>
            {m.debug_retry()}
          </Button>
        </Alert>
      )}
      {data && entries.length === 0 && <p className="m-0 text-fg-muted">{m.debug_empty()}</p>}
      <ol className="m-0 flex list-none flex-col gap-4 p-0">
        {entries.map((entry) => (
          <li key={entry.key} className="rounded-control border border-border p-3">
            <div className="flex items-start justify-between gap-2">
              <h3 className="m-0 text-base font-semibold break-words">{entry.title}</h3>
              <Button
                aria-label={m.debug_copy_entry({ title: entry.title })}
                onPress={() => copy(entry.text, toast)}
              >
                {m.debug_copy()}
              </Button>
            </div>
            <pre className={`${PRE} mt-2`}>{entry.body}</pre>
            {entry.exchange && (
              <Disclosure id={entry.key} summary={m.debug_exchange()}>
                <h4 className="m-0 mt-2 text-sm font-semibold">{m.debug_system()}</h4>
                <pre className={PRE}>{entry.exchange.system}</pre>
                <h4 className="m-0 mt-2 text-sm font-semibold">{m.debug_prompt()}</h4>
                <pre className={PRE}>{entry.exchange.prompt}</pre>
                <h4 className="m-0 mt-2 text-sm font-semibold">{m.debug_reply()}</h4>
                <pre className={PRE}>{entry.exchange.reply ?? m.debug_no_reply()}</pre>
              </Disclosure>
            )}
          </li>
        ))}
      </ol>
    </FullSheet>
  );
}
