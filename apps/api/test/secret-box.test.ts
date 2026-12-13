/** Encrypting the instance's API key at rest (secret-box.ts). */

import { describe, expect, it } from "vitest";
import { createSecretBox } from "../src/secret-box.ts";

const KEY = "sk-ant-api03-not-a-real-key-0123456789";

describe("the secret box", () => {
  it("opens what it sealed, and seals the same secret differently each time", async () => {
    const box = createSecretBox("the server's secret");
    const sealed = await box.seal(KEY);
    expect(sealed).toMatch(/^v1\.[\w-]+\.[\w-]+$/);
    expect(sealed).not.toContain(KEY);
    expect(await box.open(sealed)).toBe(KEY);
    expect(await box.seal(KEY)).not.toBe(sealed);
  });

  it("can't open what another secret sealed, and says so without throwing", async () => {
    const sealed = await createSecretBox("the old secret").seal(KEY);
    expect(await createSecretBox("a rotated secret").open(sealed)).toBeNull();
  });

  it("can't open a sealed secret that was changed, or isn't one", async () => {
    const box = createSecretBox("the server's secret");
    const sealed = await box.seal(KEY);
    const [version, iv, data = ""] = sealed.split(".");
    const flipped = `${data[0] === "A" ? "B" : "A"}${data.slice(1)}`;
    for (const damaged of [
      `${version}.${iv}.${flipped}`,
      `v2.${iv}.${data}`,
      `${version}.${iv}`,
      `${sealed}.more`,
      `${version}.AAAA.${data}`,
      `${version}.${iv}.not base64!`,
      "",
      KEY,
    ])
      expect(await box.open(damaged), damaged).toBeNull();
  });
});
