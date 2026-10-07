import { redirectLegacySection, type LegacySearchParams } from "@/lib/utils/legacy-redirect";

/** Section-first Blueprint routes predate project-scoped URLs. */
export default async function LegacyBlueprintRedirect({
  searchParams,
}: {
  searchParams: Promise<LegacySearchParams>;
}) {
  await redirectLegacySection("/blueprint", await searchParams);
}