ALTER TABLE "snapshots" ADD COLUMN "source" text DEFAULT 'production' NOT NULL;--> statement-breakpoint
ALTER TABLE "snapshots" ADD COLUMN "source_ref" text;--> statement-breakpoint
CREATE INDEX "snapshots_project_source_captured_idx" ON "snapshots" USING btree ("project_id","source","captured_at");