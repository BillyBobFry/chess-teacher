import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { authErrorText, googleErrorText } from "../src/api/errors.ts";
import { SignIn, SignUpNote } from "../src/components/SignIn.tsx";

const note = (signupMode: "open" | "invite_only") =>
  renderToStaticMarkup(createElement(SignUpNote, { signupMode }));

describe("the sign-in screen", () => {
  it("hides the password as typed, lets a browser fill it in, and offers a button to show it", () => {
    const signIn = renderToStaticMarkup(
      createElement(SignIn, { config: { googleEnabled: false, signupMode: "open" } }),
    );
    const password = signIn.match(/<input[^>]*type="password"[^>]*>/)?.[0];
    expect(password).toContain('autoComplete="current-password"');
    expect(password).toContain("required");
    expect(password).toContain('minLength="8"');
    expect(signIn).toMatch(/<button[^>]*aria-label="Show password"/);
  });
});

describe("the sign-up screen on an invite-only instance (D22)", () => {
  it("says sign-ups are by invitation, and that a new instance's first account becomes its admin, before anyone types", () => {
    expect(note("invite_only")).toBe(
      "<p>Sign-ups here are by invitation. If you are setting this instance up, the first account you create becomes its admin; otherwise ask the admin to add your email.</p>",
    );
  });

  it("says nothing of it when sign-ups are open, nor on the sign-in screen", () => {
    expect(note("open")).toBe("");
    const signIn = renderToStaticMarkup(
      createElement(SignIn, { config: { googleEnabled: false, signupMode: "invite_only" } }),
    );
    expect(signIn).not.toContain("by invitation");
  });

  it("words the refusal of an email or a Google sign-up as what, why and what next", () => {
    const refused = "This instance is invite-only. Ask its admin to add your email, then try again.";
    expect(authErrorText({ code: "signup_closed", status: 403 })).toBe(refused);
    expect(googleErrorText("signup_closed")).toBe(refused);
    expect(googleErrorText("unable_to_create_user")).toBe(
      "Signing in with Google didn't work. Try again, or use your email and a password.",
    );
  });
});
