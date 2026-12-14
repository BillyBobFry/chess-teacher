import type { ConfigResponse } from "@chess-teacher/contract";
import { useEffect, useState, type FormEvent } from "react";
import { authClient } from "../api/client.ts";
import { authErrorText, googleErrorText } from "../api/errors.ts";
import { m } from "../paraglide/messages.js";
import { Alert } from "../ui/Alert.tsx";
import { Button } from "../ui/Button.tsx";
import { SecretField } from "../ui/SecretField.tsx";
import { TextField } from "../ui/TextField.tsx";

/** The `error` Better Auth's callback sends the browser back with when signing in with Google failed. */
const googleError = () =>
  typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("error");

export function SignIn({ config }: { config: Pick<ConfigResponse, "googleEnabled" | "signupMode"> }) {
  const { googleEnabled, signupMode } = config;
  const [refused] = useState(googleError);
  // A refused Google sign-up was one: the sign-up screen says why, and who may sign up.
  const [mode, setMode] = useState<"signIn" | "signUp">(refused === "signup_closed" ? "signUp" : "signIn");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(refused && googleErrorText(refused));
  const [busy, setBusy] = useState(false);

  // Said once: a reload, or the address shared, doesn't say it again.
  useEffect(() => {
    if (!refused) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("error");
    url.searchParams.delete("error_description");
    window.history.replaceState(window.history.state, "", url);
  }, [refused]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } =
      mode === "signUp"
        ? await authClient.signUp.email({ name: name || email.split("@")[0]!, email, password })
        : await authClient.signIn.email({ email, password });
    setBusy(false);
    if (error) setError(authErrorText(error));
  };

  const google = () =>
    authClient.signIn.social({
      provider: "google",
      callbackURL: `${window.location.origin}/app/`,
      // Back here when it fails, not to Better Auth's own error page, so the refusal is worded.
      errorCallbackURL: `${window.location.origin}/app/`,
    });

  return (
    <section className="sign-in">
      <h1>{mode === "signIn" ? m.sign_in_title() : m.sign_up_title()}</h1>
      {mode === "signUp" && <SignUpNote signupMode={signupMode} />}
      <p className="muted">{mode === "signIn" ? m.sign_in_intro() : m.sign_up_intro()}</p>

      {googleEnabled && (
        <>
          <Button className="mt-4 w-full" onPress={google} isDisabled={busy}>
            {/* Google's mark, not text. */}
            <span aria-hidden>{"G"}</span> {m.sign_in_google()}
          </Button>
          <div className="divider">
            <span>{m.sign_in_or()}</span>
          </div>
        </>
      )}

      <form onSubmit={submit}>
        {mode === "signUp" && (
          <TextField label={m.field_name()} value={name} onChange={setName} autoComplete="name" />
        )}
        <TextField
          label={m.field_email()}
          type="email"
          isRequired
          value={email}
          onChange={setEmail}
          autoComplete="email"
        />
        <SecretField
          label={m.field_password()}
          name="password"
          revealLabel={m.field_password_show()}
          isRequired
          minLength={8}
          value={password}
          onChange={setPassword}
          autoComplete={mode === "signUp" ? "new-password" : "current-password"}
        />
        {error && <Alert>{error}</Alert>}
        <Button variant="primary" size="large" type="submit" isDisabled={busy}>
          {mode === "signIn" ? m.sign_in_submit() : m.sign_up_submit()}
        </Button>
      </form>

      <p className="switch">
        {mode === "signIn" ? m.sign_in_new_here() : m.sign_up_have_account()}{" "}
        <Button
          variant="link"
          onPress={() => {
            setMode(mode === "signIn" ? "signUp" : "signIn");
            setError(null);
          }}
        >
          {mode === "signIn" ? m.sign_in_to_sign_up() : m.sign_in_submit()}
        </Button>
      </p>
    </section>
  );
}

/**
 * Who may create an account, said before anyone types (D22). Whether the instance has an account
 * yet isn't public, so one sentence covers both its first visitor and later ones.
 */
export function SignUpNote({ signupMode }: Pick<ConfigResponse, "signupMode">) {
  return signupMode === "invite_only" ? <p>{m.sign_up_invite_only()}</p> : null;
}
