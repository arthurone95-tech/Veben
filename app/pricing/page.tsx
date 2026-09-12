import type { Metadata } from "next";
import MarketingLayout from "@/components/layout/marketing-layout";
import { PricingPage } from "@/components/pricing/pricing-page";
import { getUser } from "@/lib/supabase/server";
import { getPublicBillingStateAction } from "@/lib/actions/billing";
import { getProPrice, isProBillingEnabled } from "@/lib/stripe/server";

export const metadata: Metadata = {
  title: "Pricing - Veben",
  description: "Veben Pricing. Start free with the complete product, upgrade to Pro when you're ready.",
};

export default async function PricingRoute({
  searchParams,
}: {
  searchParams: Promise<{ checkout?: string }>;
}) {
  const { checkout } = await searchParams;
  const user = await getUser();
  const billing = await getPublicBillingStateAction();
  const [proPrice, proEnabled] = await Promise.all([
    getProPrice(),
    Promise.resolve(isProBillingEnabled()),
  ]);

  return (
    <MarketingLayout wide header signedIn={Boolean(user?.id)}>
      <PricingPage
        isSignedIn={Boolean(user?.id)}
        plan={billing?.plan ?? "free"}
        subscriptionStatus={billing?.status ?? null}
        checkoutState={checkout === "success" ? "success" : checkout === "cancelled" ? "cancelled" : null}
        proPrice={proPrice}
        proEnabled={proEnabled}
      />
    </MarketingLayout>
  );
}