import { redirectLegacySection, type LegacySearchParams } from "@/lib/utils/legacy-redirect";

/** Section-first routes predate project-scoped URLs. */
export default async function LegacyBlueprintDiffRedirect({
  searchParams,
}: {
  searchParams: Promise<LegacySearchParams>;
}) {
  await redirectLegacySection("/blueprint/diff", await searchParams);
}