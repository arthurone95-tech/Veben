-- Group B step 1 (docs/20 section 11.3): additive, non-destructive resolution
-- lifecycle. Nothing here changes behaviour; it only makes a resolution
-- expressible, so an existing row and its new columns cannot disagree.
--
-- Detection and resolution are stored in separate columns on purpose. The
-- original defect (docs/14 #72) was a single `commit_sha` meaning both "the
-- commit that broke the rule" and "the commit that fixed it".
ALTER TABLE "foundation_violations" ADD COLUMN "detected_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "foundation_violations" ADD COLUMN "first_commit_sha" text;--> statement-breakpoint
ALTER TABLE "foundation_violations" ADD COLUMN "latest_commit_sha" text;--> statement-breakpoint
ALTER TABLE "foundation_violations" ADD COLUMN "detection_snapshot_id" uuid;--> statement-breakpoint
ALTER TABLE "foundation_violations" ADD COLUMN "cycle" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "foundation_violations" ADD COLUMN "resolved_at" timestamp;--> statement-breakpoint
ALTER TABLE "foundation_violations" ADD COLUMN "resolved_by" text;--> statement-breakpoint
ALTER TABLE "foundation_violations" ADD COLUMN "resolution_commit_sha" text;--> statement-breakpoint
ALTER TABLE "foundation_violations" ADD COLUMN "resolution_snapshot_id" uuid;--> statement-breakpoint
ALTER TABLE "foundation_violations" ADD COLUMN "resolution_method" text;--> statement-breakpoint
ALTER TABLE "foundation_violations" ADD COLUMN "resolution_evidence" jsonb;--> statement-breakpoint
ALTER TABLE "foundation_violations" ADD COLUMN "resolution_note" text;--> statement-breakpoint
ALTER TABLE "foundation_violations" ADD CONSTRAINT "foundation_violations_detection_snapshot_id_snapshots_id_fk" FOREIGN KEY ("detection_snapshot_id") REFERENCES "public"."snapshots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "foundation_violations" ADD CONSTRAINT "foundation_violations_resolution_snapshot_id_snapshots_id_fk" FOREIGN KEY ("resolution_snapshot_id") REFERENCES "public"."snapshots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Backfills. `detected_at` defaults to now(), which for an existing row would be
-- the moment this migration ran rather than when the breach was found, so the
-- real detection time is restored from `created_at` before anything reads it.
-- Absence of proof is recorded as absence: `resolution_*` stays empty, and no
-- resolution is invented for a row this migration has never verified.
UPDATE "foundation_violations" SET "detected_at" = "created_at" WHERE "detected_at" <> "created_at";--> statement-breakpoint
UPDATE "foundation_violations" SET "first_commit_sha" = "commit_sha" WHERE "first_commit_sha" IS NULL;--> statement-breakpoint
UPDATE "foundation_violations" SET "latest_commit_sha" = "commit_sha" WHERE "latest_commit_sha" IS NULL;--> statement-breakpoint
UPDATE "foundation_violations" SET "detection_snapshot_id" = "snapshot_id" WHERE "detection_snapshot_id" IS NULL;--> statement-breakpoint
-- Adopt the index created by 0003. It was declared in the SQL but never in
-- schema.ts, so no snapshot knew about it and this migration would otherwise
-- emit a second CREATE for a name that already exists. `IF NOT EXISTS` keeps a
-- single definition: on a database that ran 0003 this is a no-op, and on one
-- that did not (a fresh `db:push`) the index is still created. The definition
-- is byte-for-byte the 0003 one, which is the useful one: every project-scoped
-- read filters project_id and orders by created_at.
CREATE INDEX IF NOT EXISTS "foundation_violations_project_created_idx" ON "foundation_violations" USING btree ("project_id","created_at");--> statement-breakpoint
-- Serves the resolved and historical lists, which filter on status.
CREATE INDEX "foundation_violations_project_status_idx" ON "foundation_violations" USING btree ("project_id","status");
