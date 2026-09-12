"use server";

import { getUser } from "@/lib/supabase/server";
import { getSubscriptionForUser } from "@/lib/db/access";
import { getAppUrl } from "@/lib/utils/app-url";
import {
  getProPriceId,
  getStripe,
  isProBillingEnabled,
  isStripeConfigured,
} from "@/lib/stripe/server";
import { toSubscriptionSummary, type SubscriptionSummary } from "@/lib/stripe/plans";

function requireUserIdOrThrow(): Promise<string> {
  return getUser().then((user) => {
    if (!user?.id) throw new Error("You must be signed in to do that.");
    return user.id;
  });
}

/** Billing state for the authenticated user's account (Free = no Stripe row). */
export async function getBillingStateAction(): Promise<SubscriptionSummary> {
  const userId = await requireUserIdOrThrow();
  const row = await getSubscriptionForUser(userId);
  return toSubscriptionSummary(row);
}

/** Public (auth-optional) billing state used by marketing pages like /pricing. */
export async function getPublicBillingStateAction(): Promise<SubscriptionSummary | null> {
  const user = await getUser();
  if (!user?.id) return null;
  const row = await getSubscriptionForUser(user.id);
  return toSubscriptionSummary(row);
}

/** Open the Stripe test-mode Checkout session for the user's Pro upgrade. */
export async function createCheckoutAction(): Promise<
  | { ok: true; url: string }
  | { ok: false; error: string }
> {
  const user = await getUser();
  if (!user?.id) return { ok: false, error: "You must be signed in to upgrade." };

  const priceId = getProPriceId();
  if (!priceId || !isStripeConfigured() || !isProBillingEnabled()) {
    return { ok: false, error: "Pro billing is not configured yet. Try again later." };
  }

  const existing = await getSubscriptionForUser(user.id);
  const stripe = getStripe();

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: `${getAppUrl()}/billing?checkout=success`,
    cancel_url: `${getAppUrl()}/pricing?checkout=cancelled`,
    client_reference_id: user.id,
    metadata: { userId: user.id },
    allow_promotion_codes: true,
    customer: existing?.stripeCustomerId ?? undefined,
    customer_email: existing?.stripeCustomerId ? undefined : (user.email ?? undefined),
  });
  if (!session.url) return { ok: false, error: "Stripe could not start the checkout." };
  return { ok: true, url: session.url };
}

/** Open the Stripe Customer Portal so the user can manage their subscription. */
export async function createPortalAction(): Promise<
  | { ok: true; url: string }
  | { ok: false; error: string }
> {
  const userId = await requireUserIdOrThrow();
  const existing = await getSubscriptionForUser(userId);
  if (!existing?.stripeCustomerId) {
    return { ok: false, error: "No subscription to manage." };
  }
  const stripe = getStripe();
  const session = await stripe.billingPortal.sessions.create({
    customer: existing.stripeCustomerId,
    return_url: `${getAppUrl()}/billing`,
  });
  if (!session.url) return { ok: false, error: "Stripe could not open billing." };
  return { ok: true, url: session.url };
}