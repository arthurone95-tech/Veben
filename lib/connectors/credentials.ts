/**
 * Secrets protection for connector access tokens (docs/08 §3).
 * Tokens are encrypted at rest with AES-256-GCM before being stored; they are
 * only decrypted on the server at the moment of use.
 */

const PAYLOAD_SEPARATOR = ":";

function getIv(): Uint8Array<ArrayBuffer> {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  return iv;
}

async function deriveKey(secret: string): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret.trim()),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: new TextEncoder().encode("veben-credentials-v1"),
      iterations: 100_000,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

function envKey(): string {
  const key = process.env.CREDENTIALS_ENCRYPTION_KEY;
  if (!key || key.length < 16) {
    throw new Error("CREDENTIALS_ENCRYPTION_KEY is not configured");
  }
  return key;
}

/** Encrypts a plaintext secret. Returns `base64(iv) : base64(ciphertext+tag)`. */
export async function encryptSecret(plaintext: string): Promise<string> {
  const key = await deriveKey(envKey());
  const iv = getIv();
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plaintext),
  );
  const ivB64 = Buffer.from(iv).toString("base64");
  const ctB64 = Buffer.from(new Uint8Array(ciphertext)).toString("base64");
  return `${ivB64}${PAYLOAD_SEPARATOR}${ctB64}`;
}

/** Decrypts a payload produced by encryptSecret. */
export async function decryptSecret(payload: string): Promise<string> {
  const sep = payload.indexOf(PAYLOAD_SEPARATOR);
  if (sep === -1) throw new Error("Malformed encrypted payload");
  const iv = Buffer.from(payload.slice(0, sep), "base64");
  const ct = Buffer.from(payload.slice(sep + 1), "base64");
  const key = await deriveKey(envKey());
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    key,
    ct,
  );
  return new TextDecoder().decode(plaintext);
}