import { createHmac, timingSafeEqual } from "crypto";

/** Constant-time HMAC verification for provider webhooks (docs/07 §5.2). */
export function verifySignature(
  secret: string | undefined,
  rawBody: string,
  headerValue: string | undefined,
  algorithm: "sha1" | "sha256",
): boolean {
  if (!secret || !headerValue) return false;
  const digest = createHmac(algorithm, secret).update(rawBody).digest();
  let providedHex = headerValue;
  if (headerValue.startsWith("sha1=") || headerValue.startsWith("sha256=")) {
    providedHex = headerValue.split("=")[1] ?? "";
  }
  let provided: Buffer;
  try {
    provided = Buffer.from(providedHex, "hex");
  } catch {
    return false;
  }
  if (!provided.length || provided.length !== digest.length) return false;
  return timingSafeEqual(provided, digest);
}