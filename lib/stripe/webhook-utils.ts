import type Stripe from "stripe";

/** Normalize a Stripe `customer` value (id string or full/expanded object) to an id. */
export function extractCustomerId(
  customer: string | Stripe.Customer | Stripe.DeletedCustomer | null | undefined,
): string | null {
  if (!customer) return null;
  return typeof customer === "string" ? customer : customer.id;
}

/** Model the DB-adjacent fields we store for a subscription, minus the row id. */
export interface SubscriptionRowInput {
  userId: string;
  stripeSubscriptionId: string;
  stripeCustomerId: string | null;
  stripePriceId: string | null;
  status: string;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
}

/**
 * Map a Stripe subscription to the row fields Veben stores. Period fields come
 * from the first subscription item in current Stripe API versions.
 */
export function subscriptionToRow(
  userId: string,
  subscription: Stripe.Subscription,
): SubscriptionRowInput {
  const priceId = subscription.items.data[0]?.price?.id ?? null;
  const item = subscription.items.data[0] ?? null;
  return {
    userId,
    stripeSubscriptionId: subscription.id,
    stripeCustomerId: extractCustomerId(subscription.customer),
    stripePriceId: priceId,
    status: subscription.status,
    currentPeriodStart: item?.current_period_start
      ? new Date(item.current_period_start * 1000)
      : null,
    currentPeriodEnd: item?.current_period_end
      ? new Date(item.current_period_end * 1000)
      : null,
    cancelAtPeriodEnd: subscription.cancel_at_period_end,
  };
}

/** Minimal, PII-free event summary for the webhook audit ledger. */
export function summarizeEvent(event: Stripe.Event): {
  type: string;
  subscription: string | null;
  customer: string | null;
} {
  const object = event.data.object as {
    id?: string;
    subscription?: string | { id?: string } | null;
    customer?: string | { id?: string } | null;
  } | null;
  const sub =
    typeof object?.subscription === "string"
      ? object.subscription
      : typeof object?.subscription === "object"
        ? (object.subscription?.id ?? null)
        : null;
  const customer =
    typeof object?.customer === "string"
      ? object.customer
      : typeof object?.customer === "object"
        ? (object.customer?.id ?? null)
        : null;
  return { type: event.type, subscription: sub, customer };
}