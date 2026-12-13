/**
 * Encrypts a secret the app keeps in its database (the instance's API key, D21): AES-256-GCM with
 * a key derived by HKDF-SHA256 from the server's secret, through WebCrypto, so it runs the same on
 * Node and on Vercel. Sealed as `v1.<iv>.<ciphertext>`, each part base64url.
 */

/** What the key is derived for: a different purpose would derive a different key from the same secret. */
const HKDF_SALT = "chess-teacher secret-box";
const HKDF_INFO = "v1 aes-256-gcm";
const VERSION = "v1";
const IV_BYTES = 12;

export interface SecretBox {
  seal: (plain: string) => Promise<string>;
  /** The secret, or null when it can't be read: sealed with another secret, or damaged. Never throws. */
  open: (sealed: string) => Promise<string | null>;
}

const encoder = new TextEncoder();

const toBase64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(binary, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

/** `secret`: the server's secret the key is derived from (LLM_SETTINGS_SECRET, else the auth secret). */
export function createSecretBox(secret: string): SecretBox {
  const { subtle } = globalThis.crypto;
  const key = subtle
    .importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"])
    .then((material) =>
      subtle.deriveKey(
        { name: "HKDF", hash: "SHA-256", salt: encoder.encode(HKDF_SALT), info: encoder.encode(HKDF_INFO) },
        material,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"],
      ),
    );
  return {
    seal: async (plain) => {
      const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
      const sealed = await subtle.encrypt({ name: "AES-GCM", iv }, await key, encoder.encode(plain));
      return [VERSION, toBase64Url(iv), toBase64Url(new Uint8Array(sealed))].join(".");
    },
    open: async (sealed) => {
      const [version, ivText, dataText, ...rest] = sealed.split(".");
      if (version !== VERSION || ivText === undefined || dataText === undefined || rest.length) return null;
      const iv = fromBase64Url(ivText);
      const data = fromBase64Url(dataText);
      if (!iv || iv.length !== IV_BYTES || !data) return null;
      try {
        // GCM's tag fails for a wrong key or a changed byte alike.
        return new TextDecoder().decode(await subtle.decrypt({ name: "AES-GCM", iv }, await key, data));
      } catch {
        return null;
      }
    },
  };
}
