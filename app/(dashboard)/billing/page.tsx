import { getBillingStateAction } from "@/lib/actions/billing";
import { getProPrice, isProBillingEnabled } from "@/lib/stripe/server";
import { BillingPage } from "@/components/billing/billing-page";

export default async function BillingRoute() {
  const [state, proPrice, proEnabled] = await Promise.all([
    getBillingStateAction(),
    getProPrice(),
    Promise.resolve(isProBillingEnabled()),
  ]);

  return <BillingPage state={state} proPrice={proPrice} proEnabled={proEnabled} />;
}