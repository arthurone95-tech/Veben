import { NextRequest, NextResponse } from "next/server";
import type Stripe from "stripe";
import { getStripe } from "@/lib/stripe/server";
import { syncSubscriptionFromEvent } from "@/lib/stripe/sync";
import { summarizeEvent } from "@/lib/stripe/webhook-utils";
import { markWebhookProcessed, recordWebhookEvent } from "@/lib/db/upserts";

/** Stripe events that can change a subscription's stored state (Phase 4 M3). */
const SUBSCRIPTION_EVENTS = new Set([
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.payment_succeeded",
  "invoice.payment_failed",
]);

export async function POST(request: NextRequest): Promise<Response> {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: "Stripe webhook is not configured." },
      { status: 503 },
    );
  }

  const payload = await request.text();
  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "Missing signature." }, { status: 400 });
  }

  let event: Stripe.Event;
  try {
    // Stripe SDK verifies the signature using the raw request body and the
    // webhook signing secret. Never trust client-side payment state.
    event = getStripe().webhooks.constructEvent(payload, signature, secret);
  } catch {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  }

  if (!SUBSCRIPTION_EVENTS.has(event.type)) {
    // Acknowledge benign events (ping, product changes, …) without touching data.
    return NextResponse.json({ received: true, ignored: event.type }, { status: 200 });
  }

  // Idempotency: the webhook_events ledger (provider + event id) makes Stripe
  // re-deliveries a no-op instead of re-writing subscription state.
  const { inserted, id } = await recordWebhookEvent({
    provider: "stripe",
    eventType: event.type,
    externalId: event.id,
    payload: summarizeEvent(event),
  });
  if (!inserted || !id) {
    return NextResponse.json({ received: true }, { status: 200 });
  }

  try {
    await syncSubscriptionFromEvent(event);
    await markWebhookProcessed(id);
    return NextResponse.json({ received: true }, { status: 200 });
  } catch (error) {
    await markWebhookProcessed(
      id,
      error instanceof Error ? error.message : "Processing failed.",
    );
    return NextResponse.json({ error: "Processing failed." }, { status: 500 });
  }
}