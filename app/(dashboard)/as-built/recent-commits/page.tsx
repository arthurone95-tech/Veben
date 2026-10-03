import { redirectLegacySection, type LegacySearchParams } from "@/lib/utils/legacy-redirect";

/** Section-first routes predate project-scoped URLs. */
export default async function LegacyAsBuiltRecentCommitsRedirect({
  searchParams,
}: {
  searchParams: Promise<LegacySearchParams>;
}) {
  await redirectLegacySection("/as-built/recent-commits", await searchParams);
}