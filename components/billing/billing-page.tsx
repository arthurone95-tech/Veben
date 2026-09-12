"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import {
  CreditCardIcon,
  ExternalLinkIcon,
  Loader2Icon,
  SparklesIcon,
  ZapIcon,
} from "lucide-react";
import { createCheckoutAction, createPortalAction } from "@/lib/actions/billing";
import type { SubscriptionSummary } from "@/lib/stripe/plans";
import { planLabel, statusLabel } from "@/lib/stripe/plans";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { StatusBanner } from "@/components/shared/status-banner";

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function BillingPage({
  state,
  proPrice,
  proEnabled,
}: {
  state: SubscriptionSummary;
  proPrice: { amount: number; currency: string; interval: string } | null;
  proEnabled: boolean;
}) {
  const searchParams = useSearchParams();
  const checkoutResult = searchParams.get("checkout");
  const [busy, setBusy] = React.useState<"checkout" | "portal" | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function run(action: "checkout" | "portal") {
    setBusy(action);
    setError(null);
    const fn = action === "checkout" ? createCheckoutAction : createPortalAction;
    const result = await fn();
    if (result.ok) {
      window.location.href = result.url;
    } else {
      setError(result.error);
      setBusy(null);
    }
  }

  const isPro = state.plan === "pro";
  const price =
    proPrice === null
      ? null
      : new Intl.NumberFormat(undefined, {
          style: "currency",
          currency: proPrice.currency,
        }).format(proPrice.amount / 100);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="font-sans text-2xl font-semibold tracking-tight">Billing</h1>

      {checkoutResult === "success" ? (
        <StatusBanner tone="success">
          Your subscription is being activated. If it does not update shortly, check back in a few
          minutes.
        </StatusBanner>
      ) : null}
      {checkoutResult === "cancelled" ? (
        <StatusBanner tone="info">Checkout was cancelled. You are still on the Free plan.</StatusBanner>
      ) : null}
      {error ? <StatusBanner tone="error">{error}</StatusBanner> : null}

      <Card>
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary/60">
              {isPro ? <SparklesIcon className="size-5 text-primary" /> : <ZapIcon className="size-5 text-primary" />}
            </div>
            <div className="min-w-0">
              <CardTitle>Current plan: {planLabel(state.plan)}</CardTitle>
              <CardDescription>
                {isPro
                  ? "Your Pro subscription is active."
                  : "You are on the Free plan — every Veben feature is available."}
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={isPro ? "default" : "outline"}>{planLabel(state.plan)}</Badge>
            {state.status ? <Badge variant={isPro ? "secondary" : "outline"}>{statusLabel(state.status)}</Badge> : null}
            {state.cancelAtPeriodEnd ? (
              <Badge variant="outline">Cancels at period end</Badge>
            ) : null}
          </div>

          {isPro ? (
            <dl className="grid grid-cols-2 gap-4 text-sm">
              <div className="rounded-lg border border-border bg-muted/40 p-4">
                <dt className="text-muted-foreground">Current period</dt>
                <dd className="mt-1 font-medium">
                  {formatDate(state.periodStart)} — {formatDate(state.periodEnd)}
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-muted/40 p-4">
                <dt className="text-muted-foreground">Status</dt>
                <dd className="mt-1 font-medium">{statusLabel(state.status)}</dd>
              </div>
            </dl>
          ) : null}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {isPro ? (
              <Button onClick={() => run("portal")} disabled={busy !== null}>
                {busy === "portal" ? <Loader2Icon className="size-4 animate-spin" /> : <CreditCardIcon className="size-4" />}
                Manage billing
              </Button>
            ) : proEnabled ? (
              <Button onClick={() => run("checkout")} disabled={busy !== null}>
                {busy === "checkout" ? <Loader2Icon className="size-4 animate-spin" /> : <SparklesIcon className="size-4" />}
                {price ? `Upgrade to Pro — ${price}/${proPrice?.interval ?? "month"}` : "Upgrade to Pro"}
              </Button>
            ) : null}
            {proEnabled ? (
              <span className="text-xs text-muted-foreground">
                Payments run in Stripe test mode.
              </span>
            ) : null}
          </div>

          {proEnabled ? (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ExternalLinkIcon className="size-3.5" />
              Manage payments, invoices, and plan changes through the Stripe billing portal.
            </p>
          ) : (
            <StatusBanner tone="info">
              Pro billing is not configured yet. Set STRIPE_SECRET_KEY and STRIPE_PRO_PRICE_ID to
              enable upgrades.
            </StatusBanner>
          )}
        </CardContent>
      </Card>
    </div>
  );
}