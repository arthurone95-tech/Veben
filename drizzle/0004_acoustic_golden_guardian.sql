CREATE EXTENSION IF NOT EXISTS "vector";
--> statement-breakpoint
CREATE TABLE "deviation_embeddings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"model" text NOT NULL,
	"dim" integer NOT NULL,
	"content_hash" text NOT NULL,
	"vector" vector(2048) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "deviation_embeddings_model_content_idx" ON "deviation_embeddings" USING btree ("model","content_hash");