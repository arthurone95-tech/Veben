import { describe, expect, it } from "vitest";
import {
  planLabel,
  statusLabel,
  toSubscriptionSummary,
  type SubscriptionSummary,
} from "@/lib/stripe/plans";

describe("billing plan helpers", () => {
  it("treats a missing row as a valid Free user", () => {
    const summary = toSubscriptionSummary(null);
    expect(summary).toEqual({
      plan: "free",
      status: null,
      periodStart: null,
      periodEnd: null,
      cancelAtPeriodEnd: false,
    } satisfies SubscriptionSummary);
  });

  it("maps active and trialing subscriptions to Pro", () => {
    const base = {
      status: "active",
      currentPeriodStart: new Date("2025-01-01T00:00:00Z"),
      currentPeriodEnd: new Date("2025-02-01T00:00:00Z"),
      cancelAtPeriodEnd: false,
    };
    expect(toSubscriptionSummary(base).plan).toBe("pro");
    expect(toSubscriptionSummary({ ...base, status: "trialing" }).plan).toBe("pro");
  });

  it("falls back to Free for non-active statuses but keeps the raw status", () => {
    for (const status of ["past_due", "unpaid", "canceled", "incomplete", "incomplete_expired", "paused"]) {
      const summary = toSubscriptionSummary({
        status,
        currentPeriodStart: null,
        currentPeriodEnd: null,
        cancelAtPeriodEnd: true,
      });
      expect(summary.plan).toBe("free");
      expect(summary.status).toBe(status);
      expect(summary.cancelAtPeriodEnd).toBe(true);
    }
  });

  it("exposes readable labels", () => {
    expect(planLabel("pro")).toBe("Pro");
    expect(planLabel("free")).toBe("Free");
    expect(statusLabel("active")).toBe("Active");
    expect(statusLabel("past_due")).toBe("Past due");
    expect(statusLabel(null)).toBe("No subscription");
  });
});