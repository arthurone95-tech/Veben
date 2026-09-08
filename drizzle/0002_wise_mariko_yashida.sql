CREATE TABLE "commits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"sha" text NOT NULL,
	"message" text NOT NULL,
	"author" text NOT NULL,
	"committed_at" timestamp NOT NULL,
	"branch" text NOT NULL,
	"changed_files" text[],
	"raw_url" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "deployments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"state" text NOT NULL,
	"environment" text,
	"url" text,
	"commit_sha" text,
	"deployed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "error_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"title" text NOT NULL,
	"level" text,
	"event_count" integer DEFAULT 0 NOT NULL,
	"release" text,
	"status" text,
	"permalink" text,
	"first_seen_at" timestamp,
	"last_seen_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhook_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"event_type" text NOT NULL,
	"external_id" text NOT NULL,
	"payload" jsonb,
	"status" text DEFAULT 'received' NOT NULL,
	"error" text,
	"processed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "inspections" ALTER COLUMN "deviation_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "connector_credentials" ADD COLUMN "config" jsonb;--> statement-breakpoint
ALTER TABLE "inspections" ADD COLUMN "project_id" uuid;--> statement-breakpoint
ALTER TABLE "inspections" ADD COLUMN "commit_sha" text;--> statement-breakpoint
ALTER TABLE "inspections" ADD COLUMN "source" text DEFAULT 'drift' NOT NULL;--> statement-breakpoint
ALTER TABLE "inspections" ADD COLUMN "resolved_reason" text;--> statement-breakpoint
ALTER TABLE "inspections" ADD COLUMN "resolved_at" timestamp;--> statement-breakpoint
ALTER TABLE "inspections" ADD COLUMN "created_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "commits" ADD CONSTRAINT "commits_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "error_groups" ADD CONSTRAINT "error_groups_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "commits_project_sha_idx" ON "commits" USING btree ("project_id","sha");--> statement-breakpoint
CREATE UNIQUE INDEX "deployments_project_external_idx" ON "deployments" USING btree ("project_id","external_id");--> statement-breakpoint
CREATE UNIQUE INDEX "error_groups_project_external_idx" ON "error_groups" USING btree ("project_id","external_id");--> statement-breakpoint
CREATE UNIQUE INDEX "webhook_events_provider_external_idx" ON "webhook_events" USING btree ("provider","external_id");--> statement-breakpoint
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;