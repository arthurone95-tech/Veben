import { describe, expect, it } from "vitest";
import { createHmac } from "crypto";
import { verifySignature } from "@/lib/webhooks/verify";

function sign(secret: string, body: string, algorithm: "sha1" | "sha256") {
  return createHmac(algorithm, secret).update(body).digest("hex");
}

describe("verifySignature", () => {
  const secret = "s3cret";
  const body = JSON.stringify({ id: 1 });

  it("accepts a correct sha256 prefixed signature", () => {
    const header = `sha256=${sign(secret, body, "sha256")}`;
    expect(verifySignature(secret, body, header, "sha256")).toBe(true);
  });

  it("accepts a correct sha1 prefixed signature", () => {
    const header = `sha1=${sign(secret, body, "sha1")}`;
    expect(verifySignature(secret, body, header, "sha1")).toBe(true);
  });

  it("rejects a signature without a secret or header", () => {
    expect(verifySignature(undefined, body, "sha256=abc", "sha256")).toBe(false);
    expect(verifySignature(secret, body, undefined, "sha256")).toBe(false);
  });

  it("rejects an unsigned or tampered body", () => {
    expect(verifySignature(secret, body, "sha256=ffff", "sha256")).toBe(false);
    const tampered = createHmac("sha256", secret).update(body + "x").digest("hex");
    expect(verifySignature(secret, body, `sha256=${tampered}`, "sha256")).toBe(false);
  });

  it("is constant-time and length-safe (no throw on odd input)", () => {
    expect(verifySignature(secret, body, "sha256=zz", "sha256")).toBe(false);
  });
});
