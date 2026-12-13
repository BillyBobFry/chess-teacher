import {
  LLM_DEFAULT_BASE_URLS,
  LLM_MODEL_EXAMPLES,
  LLM_PROVIDERS,
  type InstanceSettingsResponse,
} from "@chess-teacher/contract";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import { HttpError } from "../api/client.ts";
import { errorText } from "../api/errors.ts";
import {
  deleteLlmKeyMutation,
  instanceSettingsQuery,
  meQuery,
  saveCoachedGamesMutation,
  saveLlmMutation,
  testLlmMutation,
} from "../api/queries.ts";
import type { Toast } from "../lib/game-actions.ts";
import {
  addressChanged,
  allowanceBody,
  allowanceErrors,
  allowanceFormOf,
  coachBody,
  coachErrors,
  coachFormOf,
  hasErrors,
  keyRequired,
  PROVIDER_NAME,
  testResultText,
  withProvider,
  type AllowanceForm,
  type CoachForm,
} from "../lib/instance-settings.ts";
import { m } from "../paraglide/messages.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { ComboBox } from "../ui/ComboBox.tsx";
import { ConfirmDialog } from "../ui/Dialog.tsx";
import { RadioGroup } from "../ui/RadioGroup.tsx";
import { Select } from "../ui/Select.tsx";
import { Skeleton, SkeletonBlock, SkeletonText } from "../ui/Skeleton.tsx";
import { TextField } from "../ui/TextField.tsx";

/** A card's box, shared with its skeleton. */
const CARD = "mb-6 flex flex-col gap-4 rounded-panel border border-border p-4";

/**
 * The instance's settings, for its admin (D21): the coach's model and the allowance, each its
 * own form with its own Save. Anyone else is told they can't change them; the server refuses
 * them all the same.
 */
export function InstanceSettings({
  isAdmin,
  toast,
  onBack,
}: {
  /** Whether the user is the instance's admin; null while that isn't known. */
  isAdmin: boolean | null;
  toast: Toast;
  onBack: () => void;
}) {
  // With the account unread, the server, which refuses anyone but the admin, has the last word.
  const meFailed = useQuery(meQuery).isError;
  return (
    <section className="max-w-xl">
      <h1>{m.settings_title()}</h1>
      {isAdmin === null && !meFailed && <SettingsSkeleton />}
      {isAdmin === false && <p>{m.settings_forbidden()}</p>}
      {(isAdmin || (isAdmin === null && meFailed)) && <AdminSettings toast={toast} />}
      <Button onPress={onBack}>{m.back()}</Button>
    </section>
  );
}

function AdminSettings({ toast }: { toast: Toast }) {
  const { data, error, isError, isFetching, refetch } = useQuery(instanceSettingsQuery);
  // A retry in flight shows as loading, not as the error it is retrying.
  if (isError && !isFetching) {
    // The admin's account may have changed since the page knew it: the server has the last word.
    if (error instanceof HttpError && error.status === 403) return <p>{m.settings_forbidden()}</p>;
    return (
      <Alert className="mb-4">
        {m.settings_error()}{" "}
        <Button variant="link" onPress={() => void refetch()}>
          {m.games_retry()}
        </Button>
      </Alert>
    );
  }
  if (!data) return <SettingsSkeleton />;
  return (
    <>
      <p className="muted">{m.settings_intro()}</p>
      <CoachCard llm={data.llm} toast={toast} />
      <AllowanceCard coachedGames={data.coachedGames} toast={toast} />
    </>
  );
}

/** One of the page's forms, a region named by its heading, to find and to jump to. */
function Card({ title, children }: { title: string; children: ReactNode }) {
  const heading = useId();
  return (
    <section className={CARD} aria-labelledby={heading}>
      <h2 id={heading} className="m-0 text-xl">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** A setting the host's environment makes: what it is, and why it can't be changed here. */
function ManagedByHost({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <p className="m-0 text-fg-muted">{m.settings_managed_by_host()}</p>
    </>
  );
}

/** After a submit that found errors, the first field to fix takes focus (UX-20). */
const focusFirstInvalid = (form: RefObject<HTMLFormElement | null>) =>
  requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());

type LlmView = InstanceSettingsResponse["llm"];

function CoachCard({ llm, toast }: { llm: LlmView; toast: Toast }) {
  const [form, setForm] = useState<CoachForm>(() => coachFormOf(llm));
  // The saved key is shown as saved until the admin asks to replace it.
  const [replacing, setReplacing] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  // Replace, Keep saved key and Remove key each take away the control that was pressed: focus
  // moves to the one that takes its place (UX-22), not to the page.
  const keyRef = useRef<HTMLDivElement>(null);
  const [focusTo, setFocusTo] = useState<"key" | "replace" | null>(null);
  useEffect(() => {
    if (!focusTo) return;
    // After the dialog's own return of focus, to a Remove key that may no longer be there.
    const frame = requestAnimationFrame(() => {
      keyRef.current?.querySelector<HTMLElement>(focusTo === "key" ? "input" : "button")?.focus();
      setFocusTo(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [focusTo]);
  const save = useMutation(saveLlmMutation(() => coachBody(form)));
  const test = useMutation(testLlmMutation(() => coachBody(form)));
  const remove = useMutation(deleteLlmKeyMutation);

  if (llm.managedByHost)
    return (
      <Card title={m.settings_coach_title()}>
        <ManagedByHost>
          <p className="m-0">
            <span className="font-semibold">{m.settings_provider_label()}</span>{" "}
            {llm.provider && PROVIDER_NAME[llm.provider]()}
            <br />
            <span className="font-semibold">{m.settings_model_label()}</span> {llm.model}
          </p>
        </ManagedByHost>
      </Card>
    );

  const errors = coachErrors(llm, form);
  const shown = showErrors ? errors : {};
  const moved = addressChanged(llm, form);
  const showSavedKey = llm.keySet && llm.keyReadable && !replacing && !moved;
  const keyOptional = !keyRequired(form);
  const change = (next: CoachForm) => {
    setForm(next);
    // A result is for the settings it tried, and a failed save for what it sent.
    test.reset();
    save.reset();
  };
  const submitted = (event: FormEvent) => {
    event.preventDefault();
    if (hasErrors(errors)) {
      setShowErrors(true);
      focusFirstInvalid(formRef);
      return;
    }
    save.mutate(undefined, {
      onSuccess: (view) => {
        // The key typed goes as soon as it's saved.
        setForm(coachFormOf(view.llm));
        setReplacing(false);
        setShowErrors(false);
        toast(m.settings_coach_saved(), "success");
      },
    });
  };
  const tryIt = () => {
    if (hasErrors(errors)) {
      setShowErrors(true);
      focusFirstInvalid(formRef);
      return;
    }
    test.mutate();
  };
  const providers = LLM_PROVIDERS.map((p) => ({ value: p, label: PROVIDER_NAME[p]() }));
  const removeButton = <Button onPress={() => setConfirmingRemove(true)}>{m.settings_key_remove()}</Button>;

  return (
    <Card title={m.settings_coach_title()}>
      <p className="m-0">{m.settings_coach_intro()}</p>
      {llm.secretIsDefault && <Alert>{m.settings_secret_default()}</Alert>}
      {llm.keySet && !llm.keyReadable && <Alert>{m.settings_key_unreadable()}</Alert>}
      <form ref={formRef} className="flex flex-col gap-4" onSubmit={submitted} noValidate>
        {/* Four segments don't fit a phone's width: there, the same choice is a list (UX-56). */}
        <RadioGroup
          className="hidden sm:block"
          label={m.settings_provider_label()}
          description={m.settings_provider_description()}
          variant="segmented"
          value={form.provider}
          onChange={(provider) => change(withProvider(form, provider))}
          options={providers}
        />
        <Select
          className="sm:hidden"
          label={m.settings_provider_label()}
          description={m.settings_provider_description()}
          value={form.provider}
          onChange={(provider) => change(withProvider(form, provider))}
          options={providers}
        />
        <ComboBox
          // Another provider's examples, and its first one filled in, start afresh.
          key={form.provider}
          className="max-w-md"
          label={m.settings_model_label()}
          value={form.model}
          onChange={(model) => change({ ...form, model })}
          suggestions={LLM_MODEL_EXAMPLES[form.provider]}
          description={m.settings_model_description()}
          errorMessage={shown.model}
        />
        {form.provider !== "anthropic" && (
          <TextField
            className="max-w-md"
            label={m.settings_base_url_label()}
            description={m.settings_base_url_description({ url: LLM_DEFAULT_BASE_URLS[form.provider] })}
            placeholder={LLM_DEFAULT_BASE_URLS[form.provider]}
            type="url"
            autoComplete="off"
            spellCheck="false"
            value={form.baseUrl}
            onChange={(baseUrl) => change({ ...form, baseUrl })}
            errorMessage={shown.baseUrl}
          />
        )}
        {showSavedKey ? (
          <div ref={keyRef} className="flex flex-col gap-1">
            <span className="text-sm font-semibold">{m.settings_key_label()}</span>
            <span>
              {llm.keyHint ? m.settings_key_saved_hint({ hint: llm.keyHint }) : m.settings_key_saved()}
            </span>
            <div className="mt-1 flex flex-wrap gap-2">
              <Button
                onPress={() => {
                  setReplacing(true);
                  setFocusTo("key");
                }}
              >
                {m.settings_key_replace()}
              </Button>
              {removeButton}
            </div>
          </div>
        ) : (
          <div ref={keyRef} className="flex flex-col gap-2">
            <TextField
              className="max-w-md"
              label={keyOptional ? m.settings_key_label_optional() : m.settings_key_label()}
              description={
                form.provider === "ollama"
                  ? m.settings_key_description_ollama()
                  : m.settings_key_description()
              }
              type="password"
              // Not a password to remember: no browser should offer to save it, fill one in, or
              // suggest a new one ("new-password" does).
              autoComplete="off"
              spellCheck="false"
              name="api-key"
              value={form.apiKey}
              onChange={(apiKey) => change({ ...form, apiKey })}
              // Said even before a submit: the saved key no longer goes where the form does.
              errorMessage={moved && !form.apiKey.trim() ? errors.apiKey : shown.apiKey}
            />
            {llm.keySet && (
              <div className="flex flex-wrap gap-2">
                {replacing && !moved && (
                  <Button
                    onPress={() => {
                      setReplacing(false);
                      change({ ...form, apiKey: "" });
                      setFocusTo("replace");
                    }}
                  >
                    {m.settings_key_keep()}
                  </Button>
                )}
                {removeButton}
              </div>
            )}
          </div>
        )}
        {save.isError && <Alert>{errorText(save.error)}</Alert>}
        <div className="flex flex-wrap gap-2">
          {/* Not primary: the page has two forms, and a view has at most one (UX-12). */}
          <Button type="submit" isPending={save.isPending}>
            {m.settings_save()}
          </Button>
          <Button onPress={tryIt} isPending={test.isPending}>
            {m.settings_test()}
          </Button>
        </div>
        <p role="status" className="m-0">
          {test.data && testResultText(test.data)}
          {test.isError && errorText(test.error)}
        </p>
      </form>
      <ConfirmDialog
        open={confirmingRemove}
        title={m.settings_key_remove_title()}
        body={m.settings_key_remove_body()}
        confirmLabel={m.settings_key_remove_confirm()}
        cancelLabel={m.settings_key_remove_cancel()}
        pending={remove.isPending}
        error={remove.isError ? errorText(remove.error) : null}
        onClose={(confirmed) => {
          if (!confirmed) {
            setConfirmingRemove(false);
            remove.reset();
            return;
          }
          remove.mutate(undefined, {
            onSuccess: () => {
              setConfirmingRemove(false);
              setReplacing(false);
              change({ ...form, apiKey: "" });
              setFocusTo("key");
              toast(m.settings_key_removed(), "success");
            },
          });
        }}
      />
    </Card>
  );
}

function AllowanceCard({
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

  if (coachedGames.managedByHost)
    return (
      <Card title={m.settings_allowance_title()}>
        <ManagedByHost>
          <p className="m-0">
            {coachedGames.limit === null
              ? m.settings_allowance_unlimited()
              : m.settings_allowance_current({ limit: coachedGames.limit })}
          </p>
        </ManagedByHost>
      </Card>
    );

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

/** The settings on their way (UX-27): the intro, and the two cards' headings and fields. */
function SettingsSkeleton() {
  return (
    <Skeleton label={m.loading()}>
      <SkeletonText className="my-4 w-3/4" />
      {[3, 2].map((fields, i) => (
        <div key={i} className={CARD}>
          <SkeletonText className="w-1/3 text-xl" />
          {Array.from({ length: fields }, (_, j) => (
            <SkeletonBlock key={j} className="h-11 w-full max-w-md rounded-control" />
          ))}
          <SkeletonBlock className="h-11 w-24 rounded-control" />
        </div>
      ))}
    </Skeleton>
  );
}
