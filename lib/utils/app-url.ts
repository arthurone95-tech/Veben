/**
 * Base URL for absolute redirects (Stripe Checkout success/cancel, portal).
 * Resolution order: explicit app URL, Vercel preview/production URL, local dev.
 */
export function getAppUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_APP_URL;
  if (explicit) return explicit.replace(/\/+$/, "");
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}