import {
  ALLOWLIST_MAX_ENTRIES,
  LLM_DEFAULT_BASE_URLS,
  LLM_PROVIDERS,
  type LlmProvider,
  type InstanceSettingsResponse,
  type LlmTestResponse,
  type SignupMode,
} from "@chess-teacher/contract";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CircleAlert, CircleCheck } from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { HttpError } from "../api/client.ts";
import { errorText } from "../api/errors.ts";
import {
  addToAllowlistMutation,
  allowlistQuery,
  deleteLlmKeyMutation,
  instanceSettingsQuery,
  llmModelsMutation,
  meQuery,
  removeFromAllowlistMutation,
  saveCoachedGamesMutation,
  saveLlmMutation,
  saveSignupMutation,
  testLlmMutation,
} from "../api/queries.ts";
import type { Toast } from "../lib/game-actions.ts";
import {
  addressChanged,
  addressLeft,
  allowanceBody,
  allowanceErrors,
  allowanceFormOf,
  allowlistAddedText,
  allowlistErrors,
  allowlistFieldAfter,
  canAutoList,
  coachBody,
  coachErrors,
  coachFormOf,
  destinationKey,
  hasErrors,
  keepKeyFor,
  KEY_PLACEHOLDER,
  keyRequired,
  modelsBlocker,
  modelsBody,
  modelsNote,
  PROVIDER_NAME,
  sendableForm,
  testResultText,
  withProvider,
  type AllowanceForm,
  type CoachForm,
} from "../lib/instance-settings.ts";
import { m } from "../paraglide/messages.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { ConfirmDialog } from "../ui/Dialog.tsx";
import { RadioGroup } from "../ui/RadioGroup.tsx";
import { SearchableSelect } from "../ui/SearchableSelect.tsx";
import { SecretField } from "../ui/SecretField.tsx";
import { Select } from "../ui/Select.tsx";
import { Skeleton, SkeletonBlock, SkeletonText } from "../ui/Skeleton.tsx";
import { TextArea } from "../ui/TextArea.tsx";
import { TextField } from "../ui/TextField.tsx";

/** A card's box, shared with its skeleton. */
const CARD = "mb-6 flex flex-col gap-4 rounded-panel border border-border p-4";

/**
 * The instance's settings, for its admin (D21): the coach's model, the allowance and who may sign
 * up (D22), each its own form with its own Save; the sign-ups' allowlist changes at once. Anyone else is told they can't change them; the server refuses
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
      <SignupCard signup={data.signup} toast={toast} />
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
  // So are the model's list and its text field, each for the other ("Other…", "Choose from the list").
  const modelRef = useRef<HTMLDivElement>(null);
  const [focusTo, setFocusTo] = useState<"key" | "replace" | "model" | null>(null);
  useEffect(() => {
    if (!focusTo) return;
    // After the dialog's own return of focus, to a Remove key that may no longer be there.
    const frame = requestAnimationFrame(() => {
      if (focusTo === "model") modelRef.current?.querySelector<HTMLElement>("input")?.focus();
      else keyRef.current?.querySelector<HTMLElement>(focusTo === "key" ? "input" : "button")?.focus();
      setFocusTo(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [focusTo]);
  // The address the key in the field was typed for: it goes there and nowhere else (`keepKeyFor`).
  const [keyTypedFor, setKeyTypedFor] = useState<string | null>(null);
  // The key typed was cleared as the address changed: said until a key is typed again.
  const [keyCleared, setKeyCleared] = useState(false);
  const save = useMutation(saveLlmMutation(() => coachBody(sendableForm(form, keyTypedFor))));
  const test = useMutation(testLlmMutation(() => coachBody(sendableForm(form, keyTypedFor))));
  const remove = useMutation(deleteLlmKeyMutation);

  // The provider's own models, to choose from: listed when the provider or the address changes
  // with no key typed, when a key is typed and its field left (or Load models pressed), never as
  // each character is typed. A key typed goes only as `canAutoList` allows. A model can still be
  // typed at any time, and Save never waits for this.
  const models = useMutation(llmModelsMutation(() => modelsBody(sendableForm(form, keyTypedFor))));
  const { mutate: listModels, reset: forgetModels } = models;
  // Chosen "Other…", or typing as the list arrived: the model is typed even with a list.
  const [typingModel, setTypingModel] = useState(false);
  // Each request for the list runs once the form it was asked for has rendered, so it sends that.
  const [modelsAsked, setModelsAsked] = useState(() => (modelsBlocker(llm, coachFormOf(llm)) ? 0 : 1));
  const modelsSent = useRef(0);
  useEffect(() => {
    if (modelsAsked <= modelsSent.current) return;
    modelsSent.current = modelsAsked;
    listModels(undefined, {
      // A model being typed as the list arrives stays in its text field, typing going on there:
      // the list's field would only filter by it, and drop it on leaving. Decided before the list
      // renders, as these run before the page hears of the answer.
      onSuccess: (answer) => {
        const typed = modelRef.current?.querySelector("input");
        // Once on, it stays on for the lists after, until "Choose from the list" is pressed or
        // the provider changes.
        if (answer.ok && answer.models.length && typed && typed === document.activeElement)
          setTypingModel(true);
      },
    });
  }, [modelsAsked, listModels]);
  // A key was typed since the list was last asked for: leaving the key's field lists with it.
  const [keyToList, setKeyToList] = useState(false);
  // The address the list was last asked for, so leaving the base URL's field asks again only when it changed.
  const [listedAt, setListedAt] = useState(() => destinationKey(coachFormOf(llm)));
  // The button that asked, which stays, pending, while the list loads (UX-12).
  const [askedBy, setAskedBy] = useState<"load" | "retry" | null>(null);
  // The button that asked goes once there is a list: focus, if it was there, moves to the list (UX-22).
  const listedBy = askedBy && models.data?.ok && models.data.models.length > 0 ? modelsAsked : 0;
  useEffect(() => {
    if (!listedBy) return;
    const frame = requestAnimationFrame(() => {
      if (document.activeElement === document.body || !document.activeElement)
        modelRef.current?.querySelector<HTMLElement>("input")?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [listedBy]);
  const askModels = (next: CoachForm, by: "load" | "retry" | null = null) => {
    setKeyToList(false);
    setListedAt(destinationKey(next));
    setAskedBy(by);
    setModelsAsked((n) => n + 1);
  };
  // Leaving the base URL's field may change the note under the model, and so move all below it:
  // left by a press (Test connection, Save), that waits for the press to land, so the button isn't
  // moved from under the pointer and the press lost.
  const leaveAddress = () => {
    // With a key typed, the address may be half typed, or left on the way elsewhere: the key goes
    // there only with Load models pressed, which the note then offers.
    const left = addressLeft(llm, form, listedAt);
    if (left.list === "keep") return;
    forgetModels();
    setListedAt(left.listedAt);
    if (left.list === "ask") askModels(form);
  };
  // As the form stands when the press lands, not as it stood when the field was left.
  const latestLeaveAddress = useRef(leaveAddress);
  useLayoutEffect(() => {
    latestLeaveAddress.current = leaveAddress;
  });
  const pointerHeld = useRef(false);
  const leftWhileHeld = useRef(false);
  useEffect(() => {
    const down = () => {
      pointerHeld.current = true;
    };
    // After the release's own handlers, where the press lands.
    const up = () =>
      setTimeout(() => {
        pointerHeld.current = false;
        if (!leftWhileHeld.current) return;
        leftWhileHeld.current = false;
        latestLeaveAddress.current();
      });
    // A press that never ends in a pointerup (a context menu opened on the press, the window
    // losing focus mid-press) must not leave the pointer "held" and delay a later keyboard blur.
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    window.addEventListener("contextmenu", up, true);
    window.addEventListener("blur", up);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      window.removeEventListener("contextmenu", up, true);
      window.removeEventListener("blur", up);
    };
  }, []);

  const errors = coachErrors(llm, form);
  const shown = showErrors ? errors : {};
  const moved = addressChanged(llm, form);
  const showSavedKey = llm.keySet && llm.keyReadable && !replacing && !moved;
  const keyOptional = !keyRequired(form);
  // Every change but the key's own keeps the address the key was typed for, clearing the key
  // should the form point elsewhere; typing the key gives the form's address.
  const change = (next: CoachForm, typedFor: string | null = keyTypedFor) => {
    const kept = keepKeyFor(next, typedFor);
    setForm(kept.form);
    setKeyTypedFor(kept.keyTypedFor);
    if (kept.cleared) setKeyCleared(true);
    // A result is for the settings it tried, and a failed save for what it sent.
    test.reset();
    save.reset();
  };
  const changeProvider = (provider: LlmProvider) => {
    const next = withProvider(form, provider);
    change(next);
    // The key goes with the provider, as its field empties: nothing to say.
    setKeyCleared(false);
    setTypingModel(false);
    forgetModels();
    // Never with a key typed: the arrow keys choose each provider they pass, and a key goes only
    // where it was typed for (`withProvider` drops it, and this holds should that change).
    if (canAutoList(next, null) && !modelsBlocker(llm, next)) askModels(next);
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
        const saved = coachFormOf(view.llm);
        setForm(saved);
        setKeyTypedFor(null);
        setKeyCleared(false);
        // A key saved before its models were listed lists them now, the saved key going where it
        // was saved for (the form, as saved, has none typed).
        if (!models.data?.ok && canAutoList(saved, null) && !modelsBlocker(view.llm, saved)) askModels(saved);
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
  const note = modelsNote(llm, form, {
    pending: models.isPending,
    data: models.data,
    failure: models.isError ? errorText(models.error) : null,
    askedBy,
  });
  const providers = LLM_PROVIDERS.map((p) => ({ value: p, label: PROVIDER_NAME[p]() }));
  const keyUnreadable = llm.keySet && !llm.keyReadable;
  const removeButton = <Button onPress={() => setConfirmingRemove(true)}>{m.settings_key_remove()}</Button>;

  return (
    <Card title={m.settings_coach_title()}>
      <p className="m-0">{m.settings_coach_intro()}</p>
      {/* Only the admin sees this page, and only here is the coach set (D23): how to turn it on.
          A saved key the server can't read has its own alert instead. FAKE_LLM's stand-in is not
          a setting, so local development says off while the fake answers. */}
      {llm.source === "none" && !keyUnreadable && <p className="m-0">{m.settings_coach_off()}</p>}
      {llm.secretIsDefault && <Alert>{m.settings_secret_default()}</Alert>}
      {keyUnreadable && <Alert>{m.settings_key_unreadable()}</Alert>}
      <form ref={formRef} className="flex flex-col gap-4" onSubmit={submitted} noValidate>
        {/* Four segments don't fit a phone's width: there, the same choice is a list (UX-56). */}
        <RadioGroup
          className="hidden sm:block"
          label={m.settings_provider_label()}
          description={m.settings_provider_description()}
          variant="segmented"
          value={form.provider}
          onChange={changeProvider}
          options={providers}
        />
        <Select
          className="sm:hidden"
          label={m.settings_provider_label()}
          description={m.settings_provider_description()}
          value={form.provider}
          onChange={changeProvider}
          options={providers}
        />
        <ModelField
          fieldRef={modelRef}
          // Another provider's list starts afresh.
          key={form.provider}
          value={form.model}
          onChange={(model) => change({ ...form, model })}
          errorMessage={shown.model}
          models={models.data?.ok ? models.data.models : null}
          typing={typingModel}
          onTyping={(typing) => {
            setTypingModel(typing);
            setFocusTo("model");
          }}
          note={
            note && {
              text: note.text,
              ...(note.button && {
                button: {
                  label: note.button === "load" ? m.settings_models_load() : m.games_retry(),
                  pending: models.isPending,
                  // Load models leaves focus in the key's field, so leaving it doesn't ask again.
                  keepFocus: note.button === "load",
                  onPress: () => askModels(form, note.button),
                },
              }),
            }
          }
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
            onBlur={() => {
              if (pointerHeld.current) leftWhileHeld.current = true;
              else leaveAddress();
            }}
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
            <SecretField
              className="max-w-md"
              label={keyOptional ? m.settings_key_label_optional() : m.settings_key_label()}
              description={
                form.provider === "ollama"
                  ? m.settings_key_description_ollama()
                  : m.settings_key_description()
              }
              // An example of the form, never one that looks saved; Ollama's description says it needs none.
              placeholder={KEY_PLACEHOLDER[form.provider]?.()}
              name="api-key"
              revealLabel={m.settings_key_show()}
              value={form.apiKey}
              onChange={(apiKey) => {
                change({ ...form, apiKey }, destinationKey(form));
                setKeyCleared(false);
                setKeyToList(true);
              }}
              onBlur={() => {
                if (
                  keyToList &&
                  form.apiKey.trim() &&
                  canAutoList(form, keyTypedFor) &&
                  !modelsBlocker(llm, form)
                )
                  askModels(form);
              }}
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
        <TestResult
          result={test.data}
          failure={test.isError ? errorText(test.error) : null}
          notice={
            keyCleared ? (showSavedKey ? m.settings_key_cleared_saved() : m.settings_key_cleared()) : null
          }
        />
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

/**
 * How Test connection went, announced as it changes: a check for an answer, a warning otherwise.
 * The text says it; the icon and colour only repeat it (UX-36). Before a test, the form's own
 * notice, if any, is said here.
 */
export function TestResult({
  result,
  failure,
  notice,
}: {
  result: LlmTestResponse | undefined;
  /** The request's own failure, in words; null if none. */
  failure: string | null;
  /** A word on the form, such as a key typed cleared as the address changed; null if none. */
  notice: string | null;
}) {
  return (
    <p role="status" className="m-0">
      {result?.ok ? (
        <span className="flex items-center gap-2 font-semibold text-success">
          <CircleCheck aria-hidden className="size-5 shrink-0" />
          {testResultText(result)}
        </span>
      ) : result || failure ? (
        <span className="flex items-start gap-2 text-warning">
          <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
          {result ? testResultText(result) : failure}
        </span>
      ) : (
        notice
      )}
    </p>
  );
}

/** A line under the model's field about the provider's list, and the button that asks for it. */
export interface ModelNote {
  text: string;
  button?: { label: string; pending: boolean; keepFocus: boolean; onPress: () => void };
}

/**
 * The coach's model: chosen from the provider's own list once it is read, else typed, with a line
 * saying why there's no list and how to get it. "Other…" in the list types one instead, for a
 * model the list doesn't have, and "Choose from the list" goes back.
 */
export function ModelField({
  fieldRef,
  value,
  onChange,
  errorMessage,
  models,
  typing,
  onTyping,
  note,
}: {
  fieldRef: RefObject<HTMLDivElement | null>;
  value: string;
  onChange: (model: string) => void;
  errorMessage: string | undefined;
  /** The provider's models, or null before they are listed or when they couldn't be. */
  models: readonly string[] | null;
  /** "Other…" was chosen: typed even with a list. */
  typing: boolean;
  onTyping: (typing: boolean) => void;
  note: ModelNote | null;
}) {
  const listed = !!models?.length;
  // A list arriving as the model is typed doesn't take the text field's place: the page says
  // it's typing (`typing`), and "Choose from the list" is offered instead.
  return (
    <div ref={fieldRef} className="flex max-w-md flex-col gap-2">
      {models && listed && !typing ? (
        <SearchableSelect
          label={m.settings_model_label()}
          value={value}
          onChange={onChange}
          options={models}
          otherLabel={m.settings_model_other()}
          onOther={() => onTyping(true)}
          description={m.settings_model_description_list()}
          {...(errorMessage !== undefined ? { errorMessage } : {})}
        />
      ) : (
        <TextField
          label={m.settings_model_label()}
          description={m.settings_model_description()}
          autoComplete="off"
          spellCheck="false"
          value={value}
          onChange={onChange}
          {...(errorMessage !== undefined ? { errorMessage } : {})}
        />
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p role="status" className="m-0 text-sm">
          {note?.text}
        </p>
        {note?.button && (
          <Button
            isPending={note.button.pending}
            preventFocusOnPress={note.button.keepFocus}
            onPress={note.button.onPress}
          >
            {note.button.label}
          </Button>
        )}
        {listed && typing && (
          <Button variant="link" onPress={() => onTyping(false)}>
            {m.settings_model_choose()}
          </Button>
        )}
      </div>
    </div>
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

function SignupCard({ signup, toast }: { signup: InstanceSettingsResponse["signup"]; toast: Toast }) {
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

/** The settings on their way (UX-27): the intro, and the three cards' headings and fields. */
function SettingsSkeleton() {
  return (
    <Skeleton label={m.loading()}>
      <SkeletonText className="my-4 w-3/4" />
      {[3, 2, 2].map((fields, i) => (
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
