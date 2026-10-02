-- Group B step 1 (docs/20 section 8.2): the append-only breach-cycle log.
--
-- Without this table, `open -> resolved -> open` cannot be non-destructive: the
-- previous cycle's detection evidence, resolution proof and reopen reason would
-- have nowhere to live, and the same row would be reused for the next breach.
-- One row here per lifecycle transition, written in the same transaction as the
-- violation update, so a violation and its history can never disagree.
--
-- Append-only is a contract of the writer, not a database constraint: there is
-- no update or delete path in lib/actions or lib/engine for this table. Adding a
-- trigger to enforce it is deliberately left out of this migration, because a
-- rule that blocks deletes would also block the rule-deletion cleanup that
-- detaches a deleted rule's rows.
CREATE TABLE "foundation_violation_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"violation_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"cycle" integer DEFAULT 1 NOT NULL,
	"event" text NOT NULL,
	"commit_sha" text,
	"method" text,
	"evidence" jsonb,
	"note" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "foundation_violation_events" ADD CONSTRAINT "foundation_violation_events_violation_id_foundation_violations_id_fk" FOREIGN KEY ("violation_id") REFERENCES "public"."foundation_violations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "foundation_violation_events" ADD CONSTRAINT "foundation_violation_events_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "foundation_violation_events_violation_idx" ON "foundation_violation_events" USING btree ("violation_id","created_at");--> statement-breakpoint
CREATE INDEX "foundation_violation_events_project_idx" ON "foundation_violation_events" USING btree ("project_id","created_at");--> statement-breakpoint
-- Row-level security for direct Supabase client access. As with every other
-- table in this project, the application role (DATABASE_URL, the table owner)
-- bypasses RLS, so this policy is a second line of defence and NOT the
-- authorization mechanism: every read and write goes through
-- getProjectWithAccess() in lib/db/access.ts. The project_id carried on this
-- table exists so that check needs no join through violations.
ALTER TABLE "public"."foundation_violation_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "foundation_violation_events_owner_all"
  ON "public"."foundation_violation_events" FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM "public"."projects" p
      JOIN "public"."workspaces" w ON w."id" = p."workspace_id"
      WHERE p."id" = "foundation_violation_events"."project_id" AND w."owner_id" = auth.uid()
    )
  );
