-- Remove every keyword-engine row: the deterministic result model replaces
-- them (docs/14 #65). Deleting here also guarantees the new partial unique
-- index below cannot collide with legacy duplicate rows.
DELETE FROM "foundation_violations";--> statement-breakpoint
ALTER TABLE "foundation_violations" ADD COLUMN "verdict" text DEFAULT 'violated' NOT NULL;--> statement-breakpoint
ALTER TABLE "foundation_violations" ADD COLUMN "method" text DEFAULT 'deterministic' NOT NULL;--> statement-breakpoint
ALTER TABLE "foundation_violations" ADD COLUMN "summary" text;--> statement-breakpoint
ALTER TABLE "foundation_violations" ADD COLUMN "matched_files" jsonb;--> statement-breakpoint
ALTER TABLE "foundation_violations" ADD COLUMN "evidence" jsonb;--> statement-breakpoint
ALTER TABLE "foundation_violations" ADD COLUMN "updated_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "foundation_violations_one_open_idx" ON "foundation_violations" USING btree ("foundation_id") WHERE status = 'open';