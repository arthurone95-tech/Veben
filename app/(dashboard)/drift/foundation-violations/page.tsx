import { redirectLegacySection, type LegacySearchParams } from "@/lib/utils/legacy-redirect";

/** Section-first routes predate project-scoped URLs. */
export default async function LegacyDriftFoundationViolationsRedirect({
  searchParams,
}: {
  searchParams: Promise<LegacySearchParams>;
}) {
  await redirectLegacySection("/drift/foundation-violations", await searchParams);
}