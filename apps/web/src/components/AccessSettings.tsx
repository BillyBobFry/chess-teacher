import {
  ALLOWLIST_MAX_ENTRIES,
  type InstanceSettingsResponse,
  type SignupMode,
} from "@chess-teacher/contract";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { errorText } from "../api/errors.ts";
import {
  addToAllowlistMutation,
  allowlistQuery,
  removeFromAllowlistMutation,
  saveCoachedGamesMutation,
  saveSignupMutation,
} from "../api/queries.ts";
import type { Toast } from "../lib/game-actions.ts";
import {
  allowanceBody,
  allowanceErrors,
  allowanceFormOf,
  allowlistAddedText,
  allowlistErrors,
  allowlistFieldAfter,
  hasErrors,
  type AllowanceForm,
} from "../lib/instance-settings.ts";
import { m } from "../paraglide/messages.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { RadioGroup } from "../ui/RadioGroup.tsx";
import { Skeleton, SkeletonBlock } from "../ui/Skeleton.tsx";
import { TextArea } from "../ui/TextArea.tsx";
import { TextField } from "../ui/TextField.tsx";
import { Card, focusFirstInvalid } from "./SettingsCard.tsx";

export function AllowanceCard({
  coachedGames,
  toast,
}: {
  coachedGames: InstanceSettingsResponse["coachedGames"];
  toast: Toast;
}) {
  const [form, setForm] = useState<AllowanceForm>(() => allowanceFormOf(coachedGames));
  const [showErrors, setShowErrors] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const save = useMutation(saveCoachedGamesMutation);

  const errors = allowanceErrors(form);
  const change = (next: AllowanceForm) => {
    setForm(next);
    save.reset();
  };
  const submitted = (event: FormEvent) => {
    event.preventDefault();
    if (hasErrors(errors)) {
      setShowErrors(true);
      focusFirstInvalid(formRef);
      return;
    }
    save.mutate(allowanceBody(form).limit, {
      onSuccess: (view) => {
        setForm(allowanceFormOf(view.coachedGames));
        setShowErrors(false);
        toast(m.settings_allowance_saved(), "success");
      },
    });
  };

  return (
    <Card title={m.settings_allowance_title()}>
      <p className="m-0">{m.settings_allowance_intro()}</p>
      <form ref={formRef} className="flex flex-col gap-4" onSubmit={submitted} noValidate>
        <RadioGroup
          label={m.settings_allowance_label()}
          variant="segmented"
          value={form.unlimited ? "unlimited" : "limited"}
          onChange={(choice) => change({ ...form, unlimited: choice === "unlimited" })}
          options={[
            { value: "unlimited", label: m.settings_allowance_unlimited() },
            { value: "limited", label: m.settings_allowance_limited() },
          ]}
        />
        <TextField
          className="max-w-[16ch]"
          label={m.settings_allowance_limit_label()}
          inputMode="numeric"
          autoComplete="off"
          isDisabled={form.unlimited}
          value={form.limit}
          onChange={(limit) => change({ ...form, limit })}
          errorMessage={showErrors ? errors.limit : undefined}
        />
        {save.isError && <Alert>{errorText(save.error)}</Alert>}
        <Button className="self-start" type="submit" isPending={save.isPending}>
          {m.settings_save()}
        </Button>
      </form>
    </Card>
  );
}

export function SignupCard({ signup, toast }: { signup: InstanceSettingsResponse["signup"]; toast: Toast }) {
  const [mode, setMode] = useState<SignupMode>(signup.mode);
  const save = useMutation(saveSignupMutation);
  const submitted = (event: FormEvent) => {
    event.preventDefault();
    save.mutate(mode, {
      onSuccess: (view) => {
        setMode(view.signup.mode);
        toast(m.settings_signup_saved(), "success");
      },
    });
  };
  return (
    <Card title={m.settings_signup_title()}>
      <p className="m-0">{m.settings_signup_intro()}</p>
      <form className="flex flex-col gap-4" onSubmit={submitted} noValidate>
        <RadioGroup
          label={m.settings_signup_label()}
          variant="segmented"
          value={mode}
          onChange={(next) => {
            setMode(next);
            save.reset();
          }}
          options={[
            { value: "invite_only", label: m.settings_signup_invite_only() },
            { value: "open", label: m.settings_signup_open() },
          ]}
        />
        {/* The rule's refusal, as the server words it, so the reason stays in view (D22). */}
        {save.isError && <Alert>{errorText(save.error)}</Alert>}
        <Button className="self-start" type="submit" isPending={save.isPending}>
          {m.settings_save()}
        </Button>
      </form>
      {/* Changeable while sign-ups are open too: unused then, and harmless. */}
      <Allowlist open={signup.mode === "open"} />
    </Card>
  );
}

/**
 * The emails and domains that may sign up while sign-ups are invite-only. Adding and removing
 * apply at once, with no Save, as removing the coach's key does; removing asks nothing first, as
 * an entry is added again as easily, and the accounts it let in stay.
 */
function Allowlist({ open }: { open: boolean }) {
  const heading = useId();
  const list = useQuery(allowlistQuery);
  const add = useMutation(addToAllowlistMutation);
  const remove = useMutation(removeFromAllowlistMutation);
  const [text, setText] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const [said, setSaid] = useState<string[]>([]);
  // Each entry on its way out, so two quick removes both show pending: the mutation's own state
  // knows only the latest.
  const [removing, setRemoving] = useState<ReadonlySet<string>>(new Set());
  // After Add, the field; after Remove, the next entry's Remove, else the one before, else the
  // field: never the page, as the button pressed may be gone (UX-22).
  const box = useRef<HTMLDivElement>(null);
  const [focusTo, setFocusTo] = useState<string | null>(null);
  useEffect(() => {
    if (!focusTo) return;
    const frame = requestAnimationFrame(() => {
      const target =
        focusTo === "field"
          ? box.current?.querySelector<HTMLElement>("textarea")
          : box.current?.querySelector<HTMLElement>(`[data-entry="${CSS.escape(focusTo)}"]`);
      (target ?? box.current?.querySelector<HTMLElement>("textarea"))?.focus();
      setFocusTo(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [focusTo]);

  const errors = allowlistErrors(text);
  const submitted = (event: FormEvent) => {
    event.preventDefault();
    if (hasErrors(errors)) {
      setShowErrors(true);
      setFocusTo("field");
      return;
    }
    add.mutate(text, {
      onSuccess: (result) => {
        setText(allowlistFieldAfter(result));
        setShowErrors(false);
        setSaid(allowlistAddedText(result, ALLOWLIST_MAX_ENTRIES));
        setFocusTo("field");
      },
    });
  };
  const entries = list.data?.entries ?? [];
  const removeEntry = (id: string, entry: string) => {
    const staying = entries.filter((e) => e.id === id || !removing.has(e.id));
    const at = staying.findIndex((e) => e.id === id);
    const next = staying[at + 1] ?? staying[at - 1];
    setRemoving((ids) => new Set(ids).add(id));
    // mutateAsync, not mutate's callbacks, which run for the latest call alone.
    remove
      .mutateAsync(id)
      .then(
        () => {
          setSaid([m.settings_allowlist_removed({ entry })]);
          setFocusTo(next ? next.id : "field");
        },
        () => {},
      )
      .finally(() =>
        setRemoving((ids) => {
          const left = new Set(ids);
          left.delete(id);
          return left;
        }),
      );
  };

  return (
    <section ref={box} className="flex flex-col gap-3 border-t border-border pt-4" aria-labelledby={heading}>
      <h3 id={heading} className="m-0 text-lg">
        {m.settings_allowlist_title()}
      </h3>
      <p className="m-0 text-fg-muted">{m.settings_allowlist_description()}</p>
      {open && <p className="m-0 font-semibold">{m.settings_allowlist_unused()}</p>}
      <form className="flex flex-col gap-3" onSubmit={submitted} noValidate>
        <TextArea
          label={m.settings_allowlist_add_label()}
          description={m.settings_allowlist_add_description()}
          rows={2}
          value={text}
          onChange={(next) => {
            setText(next);
            add.reset();
          }}
          errorMessage={showErrors ? errors.entry : undefined}
        />
        {add.isError && <Alert>{errorText(add.error)}</Alert>}
        <Button className="self-start" type="submit" isPending={add.isPending}>
          {m.settings_allowlist_add()}
        </Button>
      </form>
      <div role="status" className="flex flex-col gap-1">
        {said.map((line, i) => (
          <p key={i} className="m-0">
            {line}
          </p>
        ))}
      </div>
      {remove.isError && <Alert>{errorText(remove.error)}</Alert>}
      {list.isError && !list.isFetching ? (
        <Alert>
          {m.settings_allowlist_error()}{" "}
          <Button variant="link" onPress={() => void list.refetch()}>
            {m.games_retry()}
          </Button>
        </Alert>
      ) : !list.data ? (
        <Skeleton label={m.loading()}>
          <SkeletonBlock className="h-11 w-full rounded-control" />
        </Skeleton>
      ) : entries.length === 0 ? (
        <p className="m-0">{m.settings_allowlist_empty()}</p>
      ) : (
        <>
          <p className="m-0 text-fg-muted">{m.settings_allowlist_count({ count: entries.length })}</p>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {entries.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3">
                <span className="min-w-0 [overflow-wrap:anywhere]">{e.entry}</span>
                <Button
                  data-entry={e.id}
                  aria-label={m.settings_allowlist_remove_label({ entry: e.entry })}
                  isPending={removing.has(e.id)}
                  onPress={() => removeEntry(e.id, e.entry)}
                >
                  {m.settings_allowlist_remove()}
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
