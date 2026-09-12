export type Plan = "free" | "pro";

export interface SubscriptionSummary {
  plan: Plan;
  /** Raw Stripe subscription status when present (active, past_due, canceled, …). */
  status: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}

/** Statuses that grant the paid Pro plan. Everything else falls back to Free. */
const ACTIVE_PLAN_STATUSES = new Set(["active", "trialing"]);

/**
 * Summarize a subscription row for display. No row (or a non-active row) is
 * still a valid Free user; only an active/trialing Stripe subscription grants
 * Pro.
 */
export function toSubscriptionSummary(
  row: {
    status: string;
    currentPeriodStart: Date | null;
    currentPeriodEnd: Date | null;
    cancelAtPeriodEnd: boolean;
  } | null,
): SubscriptionSummary {
  if (!row) {
    return {
      plan: "free",
      status: null,
      periodStart: null,
      periodEnd: null,
      cancelAtPeriodEnd: false,
    };
  }
  return {
    plan: ACTIVE_PLAN_STATUSES.has(row.status) ? "pro" : "free",
    status: row.status,
    periodStart: row.currentPeriodStart?.toISOString() ?? null,
    periodEnd: row.currentPeriodEnd?.toISOString() ?? null,
    cancelAtPeriodEnd: row.cancelAtPeriodEnd,
  };
}

export function planLabel(plan: Plan): string {
  return plan === "pro" ? "Pro" : "Free";
}

export function statusLabel(status: string | null): string {
  if (!status) return "No subscription";
  const labels: Record<string, string> = {
    active: "Active",
    trialing: "Trialing",
    past_due: "Past due",
    unpaid: "Unpaid",
    canceled: "Canceled",
    incomplete: "Incomplete",
    incomplete_expired: "Expired",
    paused: "Paused",
  };
  return labels[status] ?? status;
}