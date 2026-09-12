import type { Plan } from "@/lib/stripe/plans";

/**
 * Public plan definitions shown on /pricing. Feature lists must reflect real,
 * approved Veben functionality only. When a Free/Pro limit is not yet decided,
 * describe it in words ("coming") instead of inventing a number.
 *
 * Displayed Pro pricing comes from the live Stripe Price (STRIPE_PRO_PRICE_ID);
 * features below are the Free/Pro delta items curators can edit.
 */
export interface PlanInfo {
  plan: Plan;
  name: string;
  tagline: string;
  features: string[];
  cta: string;
}

export const PLANS: Record<Plan, PlanInfo> = {
  free: {
    plan: "free",
    name: "Free",
    tagline: "The complete Veben experience today.",
    features: [
      "Unlimited workspaces and projects",
      "Blueprint with locked versions and revisions",
      "Foundation rules with violation alerts",
      "Drift radar with Deviation scoring",
      "Inspect causal traces",
      "Read-only GitHub, Vercel, and Sentry connections",
      "Unified project History",
    ],
    cta: "Get started free",
  },
  pro: {
    plan: "pro",
    name: "Pro",
    tagline:
      "Support Veben and unlock Pro capabilities as they roll out.",
    features: [
      "Everything in Free",
      "Pro capabilities as they are released",
    ],
    cta: "Upgrade to Pro",
  },
};