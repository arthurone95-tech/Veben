import { redirectLegacySection, type LegacySearchParams } from "@/lib/utils/legacy-redirect";

/** Section-first routes predate project-scoped URLs. */
export default async function LegacyDriftInspectRedirect({
  searchParams,
}: {
  searchParams: Promise<LegacySearchParams>;
}) {
  await redirectLegacySection("/drift/inspect", await searchParams);
}