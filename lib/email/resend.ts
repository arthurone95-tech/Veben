import { Resend } from "resend";

let resendInstance: Resend | null = null;

/**
 * Reusable server-side Resend client (Phase 4 M4). The API key is read from
 * RESEND_API_KEY. Never import this module from a client component, and never
 * send real emails to arbitrary addresses outside of development.
 */
export function getResend(): Resend | null {
  const key = process.env.RESEND_API_KEY;
  if (!key) return null;
  if (!resendInstance) {
    resendInstance = new Resend(key);
  }
  return resendInstance;
}

/** True when a Resend API key is present. */
export function isResendConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY);
}

/** Configured sender display name. */
export function getFromName(): string {
  return process.env.RESEND_FROM_NAME ?? "Veben";
}

/** Configured sender address; falls back to the Resend onboarding sender. */
export function getFromAddress(): string {
  return process.env.RESEND_FROM_ADDRESS ?? "onboarding@resend.dev";
}

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

/** Send a single transactional email. Returns a result instead of throwing. */
export async function sendEmail(
  input: SendEmailInput,
): Promise<{ ok: boolean; error?: string; id?: string }> {
  const resend = getResend();
  if (!resend) {
    return { ok: false, error: "Resend is not configured (RESEND_API_KEY)." };
  }
  try {
    const { data, error } = await resend.emails.send({
      from: `${getFromName()} <${getFromAddress()}>`,
      to: [input.to],
      subject: input.subject,
      html: input.html,
      text: input.text,
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true, id: data?.id };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Email sending failed.",
    };
  }
}