"use client";

import * as React from "react";
import Link from "next/link";
import {
  CheckIcon,
  CreditCardIcon,
  ExternalLinkIcon,
  Loader2Icon,
  SparklesIcon,
} from "lucide-react";
import { createCheckoutAction, createPortalAction } from "@/lib/actions/billing";
import { PLANS } from "@/config/plans";
import type { Plan } from "@/lib/stripe/plans";
import { planLabel, statusLabel } from "@/lib/stripe/plans";
import { Button } from "@/components/ui/button";
import { StatusBanner } from "@/components/shared/status-banner";
import { cn } from "cn";

export function PricingPage({
  isSignedIn,
  plan,
  subscriptionStatus,
  checkoutState,
  proPrice,
  proEnabled,
}: {
  isSignedIn: boolean;
  plan: Plan;
  subscriptionStatus: string | null;
  checkoutState: "success" | "cancelled" | null;
  proPrice: { amount: number; currency: string; interval: string } | null;
  proEnabled: boolean;
}) {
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

  const price =
    proPrice === null
      ? null
      : new Intl.NumberFormat(undefined, {
          style: "currency",
          currency: proPrice.currency,
        }).format(proPrice.amount / 100);

  return (
    <div className="space-y-12">
      <div className="text-center">
        <h1 className="text-4xl font-bold">Pricing</h1>
        <p className="mx-auto mt-3 max-w-2xl text-lg text-muted-foreground">
          Start free with the complete Veben experience. Upgrade to Pro to support Veben and unlock
          Pro capabilities as they roll out.
        </p>
      </div>

      {checkoutState === "success" && isSignedIn ? (
        <StatusBanner tone="success">
          Your subscription is being activated. See the Billing page for details.
        </StatusBanner>
      ) : null}
      {checkoutState === "cancelled" ? (
        <StatusBanner tone="info">Checkout was cancelled. You remain on the Free plan.</StatusBanner>
      ) : null}
      {error ? <StatusBanner tone="error">{error}</StatusBanner> : null}

      {isSignedIn && plan === "pro" ? (
        <div className="mx-auto max-w-2xl">
          <StatusBanner tone="success">
            You are on the {planLabel(plan)} plan ({statusLabel(subscriptionStatus)}). Manage your
            subscription from{" "}
            <Link href="/billing" className="underline hover:text-on-track">
              Billing
            </Link>
            .
          </StatusBanner>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-8 md:grid-cols-2 lg:max-w-4xl mx-auto">
        {(Object.keys(PLANS) as Plan[]).map((key) => {
          const info = PLANS[key];
          const featured = key === "pro";
          const isCurrent = isSignedIn && key === plan;
          return (
            <div
              key={key}
              className={cn(
                "flex flex-col rounded-xl border bg-card p-8",
                featured ? "border-primary/50 shadow-lg shadow-primary/5" : "border-border",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-2xl font-bold">{info.name}</h3>
              </div>
              <p className="mt-2 text-muted-foreground">{info.tagline}</p>

              {featured && price ? (
                <p className="mt-5">
                  <span className="text-4xl font-semibold">{price}</span>
                  <span className="text-muted-foreground"> / {proPrice?.interval ?? "month"}</span>
                </p>
              ) : featured && !proEnabled ? (
                <p className="mt-5 text-muted-foreground">Coming soon</p>
              ) : (
                <p className="mt-5">
                  <span className="text-4xl font-semibold">$0</span>
                  <span className="text-muted-foreground"> / month</span>
                </p>
              )}

              <ul className="mb-8 mt-6 space-y-3 text-sm text-foreground">
                {info.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5">
                    <CheckIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>

              <div className="mt-auto pt-2">
                {key === "pro" ? (
                  isCurrent ? (
                    <Button
                      className="w-full"
                      onClick={() => run("portal")}
                      disabled={busy !== null}
                    >
                      {busy === "portal" ? (
                        <Loader2Icon className="size-4 animate-spin" />
                      ) : (
                        <CreditCardIcon className="size-4" />
                      )}
                      Manage billing
                    </Button>
                  ) : isSignedIn ? (
                    <Button
                      className="w-full"
                      onClick={() => run("checkout")}
                      disabled={busy !== null || !proEnabled}
                    >
                      {busy === "checkout" ? (
                        <Loader2Icon className="size-4 animate-spin" />
                      ) : (
                        <SparklesIcon className="size-4" />
                      )}
                      {proEnabled ? info.cta : "Coming soon"}
                    </Button>
                  ) : (
                    <Button nativeButton={false} render={<a href="/signup" />} className="w-full">
                      {info.cta}
                    </Button>
                  )
                ) : (
                  <Button
                    nativeButton={false}
                    render={<a href={isSignedIn ? "/projects" : "/signup"} />}
                    variant="outline"
                    className="w-full"
                  >
                    {info.cta}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {isSignedIn && plan === "pro" ? (
        <p className="flex items-center justify-center gap-1.5 text-center text-sm text-muted-foreground">
          <ExternalLinkIcon className="size-4" />
          Invoices, payment methods, and plan changes live in the Stripe billing portal.
        </p>
      ) : null}
    </div>
  );
}