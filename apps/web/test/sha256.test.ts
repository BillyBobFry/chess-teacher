import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { sha256 } from "../src/lib/sha256.ts";

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
const bytesOf = (length: number) => Uint8Array.from({ length }, (_, i) => (i * 31 + 7) % 256);

describe("the SHA-256 used without crypto.subtle", () => {
  it("gives the published digests of the empty string and abc", () => {
    expect(hex(sha256(new Uint8Array()))).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    expect(hex(sha256(new TextEncoder().encode("abc")))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("agrees with Node's on either side of the block and padding boundaries, and on a long input", () => {
    for (const length of [0, 3, 55, 56, 57, 63, 64, 65, 1000]) {
      const data = bytesOf(length);
      expect(hex(sha256(data)), `${length} bytes`).toBe(createHash("sha256").update(data).digest("hex"));
    }
  });
});
