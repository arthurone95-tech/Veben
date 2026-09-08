CREATE TABLE "foundation_violations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"foundation_id" uuid,
	"snapshot_id" uuid,
	"commit_sha" text NOT NULL,
	"match_kind" text NOT NULL,
	"matched" text NOT NULL,
	"rule" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "foundations" ADD COLUMN "created_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "foundation_violations" ADD CONSTRAINT "foundation_violations_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "foundation_violations" ADD CONSTRAINT "foundation_violations_foundation_id_foundations_id_fk" FOREIGN KEY ("foundation_id") REFERENCES "public"."foundations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "foundation_violations" ADD CONSTRAINT "foundation_violations_snapshot_id_snapshots_id_fk" FOREIGN KEY ("snapshot_id") REFERENCES "public"."snapshots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "foundation_violations_dedupe_idx" ON "foundation_violations" USING btree ("commit_sha","foundation_id","match_kind");--> statement-breakpoint
CREATE INDEX "foundation_violations_project_created_idx" ON "foundation_violations" USING btree ("project_id","created_at");--> statement-breakpoint
ALTER TABLE "public"."foundation_violations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- foundation_violations (via project -> workspace owner)
CREATE POLICY "foundation_violations_owner_all"
  ON "public"."foundation_violations" FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM "public"."projects" p
      JOIN "public"."workspaces" w ON w."id" = p."workspace_id"
      WHERE p."id" = "foundation_violations"."project_id" AND w."owner_id" = auth.uid()
    )
  );