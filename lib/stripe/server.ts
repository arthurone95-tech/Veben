import Stripe from "stripe";

let stripeInstance: Stripe | null = null;

/**
 * Reusable server-side Stripe client (Phase 4 M3). Secret key is read from
 * STRIPE_SECRET_KEY (Stripe test mode during development). Never import this
 * module from a client component.
 */
export function getStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    throw new Error("STRIPE_SECRET_KEY is not configured.");
  }
  if (!stripeInstance) {
    stripeInstance = new Stripe(key);
  }
  return stripeInstance;
}

/** True when a Stripe key is present so the app degrades gracefully without one. */
export function isStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

/** Stripe Price id for the Pro plan, configured per environment. */
export function getProPriceId(): string | null {
  return process.env.STRIPE_PRO_PRICE_ID ?? null;
}

/** True when a secret key AND a Pro price id exist, i.e. Pro checkout can run. */
export function isProBillingEnabled(): boolean {
  return isStripeConfigured() && Boolean(getProPriceId());
}

/** Pro plan price metadata read from the configured Stripe Price, if available. */
export async function getProPrice(): Promise<{
  amount: number;
  currency: string;
  interval: string;
} | null> {
  const priceId = getProPriceId();
  if (!priceId || !isStripeConfigured()) return null;
  try {
    const price = await getStripe().prices.retrieve(priceId);
    if (!price || price.unit_amount === null) return null;
    return {
      amount: price.unit_amount,
      currency: price.currency,
      interval: price.recurring?.interval ?? "month",
    };
  } catch {
    return null;
  }
}