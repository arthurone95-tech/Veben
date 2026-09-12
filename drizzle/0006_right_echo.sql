CREATE TABLE "user_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"stripe_customer_id" text,
	"stripe_subscription_id" text NOT NULL,
	"stripe_price_id" text,
	"status" text DEFAULT 'incomplete' NOT NULL,
	"current_period_start" timestamp,
	"current_period_end" timestamp,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "user_subscriptions_subscription_idx" ON "user_subscriptions" USING btree ("stripe_subscription_id");--> statement-breakpoint
CREATE INDEX "user_subscriptions_user_idx" ON "user_subscriptions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_subscriptions_customer_idx" ON "user_subscriptions" USING btree ("stripe_customer_id");--> statement-breakpoint
-- Row-level security for direct Supabase client access. The application role
-- (DATABASE_URL, owner) bypasses RLS; server actions enforce ownership via
-- lib/db/access. These policies make the table safe if it is ever queried
-- with an authenticated Supabase client context.
ALTER TABLE "user_subscriptions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "user_subscriptions_select_own" ON "user_subscriptions" FOR SELECT USING ("user_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "user_subscriptions_insert_own" ON "user_subscriptions" FOR INSERT WITH CHECK ("user_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "user_subscriptions_update_own" ON "user_subscriptions" FOR UPDATE USING ("user_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "user_subscriptions_delete_own" ON "user_subscriptions" FOR DELETE USING ("user_id" = (select auth.uid()));