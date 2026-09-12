import { describe, expect, it, beforeAll, afterAll } from "vitest";
import Stripe from "stripe";
import { getStripe } from "@/lib/stripe/server";
import { summarizeEvent, extractCustomerId, subscriptionToRow } from "@/lib/stripe/webhook-utils";

const WEBHOOK_SECRET = "whsec_test_signature";
const OLD_KEY = process.env.STRIPE_SECRET_KEY;

describe("stripe webhook signature handling", () => {
  beforeAll(() => {
    process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
  });
  afterAll(() => {
    if (OLD_KEY === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = OLD_KEY;
  });

  it("accepts a signature generated for a known event and payload", () => {
    const stripe = getStripe();
    const payload = JSON.stringify({
      id: "evt_123",
      object: "event",
      type: "customer.subscription.updated",
      data: { object: { id: "sub_123", object: "subscription" } },
    });
    const header = stripe.webhooks.generateTestHeaderString({
      payload,
      secret: WEBHOOK_SECRET,
    });
    const event = stripe.webhooks.constructEvent(payload, header, WEBHOOK_SECRET);
    expect(event.id).toBe("evt_123");
    expect(event.type).toBe("customer.subscription.updated");
  });

  it("rejects a payload whose content was modified after signing", () => {
    const stripe = getStripe();
    const payload = JSON.stringify({
      id: "evt_123",
      object: "event",
      type: "customer.subscription.updated",
      data: { object: { id: "sub_123" } },
    });
    const header = stripe.webhooks.generateTestHeaderString({
      payload,
      secret: WEBHOOK_SECRET,
    });
    const tampered = payload.replace("sub_123", "sub_999");
    expect(() => stripe.webhooks.constructEvent(tampered, header, WEBHOOK_SECRET)).toThrow();
  });

  it("rejects a signature generated with the wrong secret", () => {
    const stripe = getStripe();
    const payload = JSON.stringify({ id: "evt_123", object: "event", type: "ping" });
    const header = stripe.webhooks.generateTestHeaderString({
      payload,
      secret: "whsec_wrong",
    });
    expect(() => stripe.webhooks.constructEvent(payload, header, WEBHOOK_SECRET)).toThrow();
  });
});

describe("stripe webhook utilities", () => {
  it("summarizes events without storing raw payload PII", () => {
    const summary = summarizeEvent({
      id: "evt_1",
      object: "event",
      type: "invoice.payment_failed",
      data: { object: { id: "in_1", subscription: "sub_1", customer: "cus_1" } },
    } as unknown as Stripe.Event);
    expect(summary).toEqual({ type: "invoice.payment_failed", subscription: "sub_1", customer: "cus_1" });
  });

  it("extracts a customer id from a full or expanded customer object", () => {
    expect(extractCustomerId("cus_1")).toBe("cus_1");
    expect(extractCustomerId({ id: "cus_2", object: "customer" } as unknown as Stripe.Customer)).toBe("cus_2");
    expect(extractCustomerId(null)).toBeNull();
    expect(
      extractCustomerId({ id: "cus_3", deleted: true, object: "customer" } as unknown as Stripe.DeletedCustomer),
    ).toBe("cus_3");
  });

  it("maps a subscription with period fields on the first item", () => {
    const subscription = {
      id: "sub_1",
      status: "active",
      cancel_at_period_end: false,
      metadata: { userId: "user-1" },
      customer: "cus_1",
      items: {
        data: [
          {
            price: { id: "price_1" },
            current_period_start: 1700000000,
            current_period_end: 1702592000,
          },
        ],
      },
    } as unknown as Stripe.Subscription;

    const row = subscriptionToRow("user-1", subscription);
    expect(row).toMatchObject({
      userId: "user-1",
      stripeSubscriptionId: "sub_1",
      stripeCustomerId: "cus_1",
      stripePriceId: "price_1",
      status: "active",
      cancelAtPeriodEnd: false,
    });
    expect(row.currentPeriodStart?.getTime()).toBe(1700000000 * 1000);
    expect(row.currentPeriodEnd?.getTime()).toBe(1702592000 * 1000);
  });
});