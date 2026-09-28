DROP INDEX "foundation_violations_dedupe_idx";--> statement-breakpoint
ALTER TABLE "foundation_violations" DROP COLUMN "match_kind";--> statement-breakpoint
ALTER TABLE "foundation_violations" DROP COLUMN "matched";