import { desc, eq, sql } from "drizzle-orm";
import type Stripe from "stripe";
import { db } from "@/lib/db";
import { userSubscriptions } from "@/lib/db/schema";
import { getStripe } from "./server";
import {
  extractCustomerId,
  subscriptionToRow,
} from "./webhook-utils";

function isSubscriptionLike(value: unknown): value is Stripe.Subscription {
  return Boolean(value) && typeof (value as Stripe.Subscription).id === "string";
}

/**
 * Retrieve the canonical Stripe subscription for an event. For
 * customer.subscription.* events the object is already a subscription; for
 * checkout.session.completed and invoice.* we look up the subscription id
 * (or embedded object) and fetch the latest state.
 */
async function resolveSubscription(
  event: Stripe.Event,
): Promise<Stripe.Subscription | null> {
  const object = event.data.object as { id?: string; subscription?: unknown };

  if (event.type.startsWith("customer.subscription.")) {
    return isSubscriptionLike(object) ? object : null;
  }

  let subscriptionId: string | null = null;
  if (isSubscriptionLike(object.subscription)) {
    subscriptionId = (object.subscription as Stripe.Subscription).id;
  } else if (typeof object.subscription === "string") {
    subscriptionId = object.subscription;
  }
  if (!subscriptionId) return null;

  try {
    return await getStripe().subscriptions.retrieve(subscriptionId);
  } catch {
    return null;
  }
}

/** Resolve the Veben user id that a Stripe record belongs to. */
async function resolveUserId(
  event: Stripe.Event,
  subscription: Stripe.Subscription,
): Promise<string | null> {
  const object = event.data.object as { metadata?: Record<string, string>; client_reference_id?: string };

  let userId = object.metadata?.userId ?? subscription.metadata?.userId ?? null;
  if (!userId && object.client_reference_id) userId = object.client_reference_id;
  if (!userId) userId = subscription.metadata?.userId ?? null;

  if (!userId) {
    const customerId = extractCustomerId(subscription.customer);
    if (customerId) {
      const rows = await db
        .select({ userId: userSubscriptions.userId })
        .from(userSubscriptions)
        .where(eq(userSubscriptions.stripeCustomerId, customerId))
        .orderBy(desc(userSubscriptions.updatedAt))
        .limit(1);
      userId = rows[0]?.userId ?? null;
    }
  }
  return userId;
}

/** Insert or update the user_subscriptions row for a Stripe subscription. */
export async function upsertSubscriptionFromStripe(
  userId: string,
  subscription: Stripe.Subscription,
): Promise<void> {
  const row = subscriptionToRow(userId, subscription);
  await db
    .insert(userSubscriptions)
    .values({ ...row, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: userSubscriptions.stripeSubscriptionId,
      set: {
        userId: sql`excluded.user_id`,
        stripeCustomerId: sql`excluded.stripe_customer_id`,
        stripePriceId: sql`excluded.stripe_price_id`,
        status: sql`excluded.status`,
        currentPeriodStart: sql`excluded.current_period_start`,
        currentPeriodEnd: sql`excluded.current_period_end`,
        cancelAtPeriodEnd: sql`excluded.cancel_at_period_end`,
        updatedAt: sql`excluded.updated_at`,
      },
    });
}

/**
 * Sync a user's subscription record from a Stripe webhook event. Idempotent;
 * callers guard with the webhook_events ledger before invoking.
 */
export async function syncSubscriptionFromEvent(event: Stripe.Event): Promise<void> {
  const subscription = await resolveSubscription(event);
  if (!subscription) return;
  const userId = await resolveUserId(event, subscription);
  if (!userId) return;
  await upsertSubscriptionFromStripe(userId, subscription);
}