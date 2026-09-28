import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const workspaces = pgTable("workspaces", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  ownerId: uuid("owner_id").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const projects = pgTable("projects", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  name: text("name").notNull(),
  repoUrl: text("repo_url"),
});

export const blueprints = pgTable("blueprints", {
  id: uuid("id").defaultRandom().primaryKey(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id),
  version: integer("version").notNull(),
  content: text("content").notNull(),
  isLocked: boolean("is_locked").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const revisions = pgTable("revisions", {
  id: uuid("id").defaultRandom().primaryKey(),
  blueprintId: uuid("blueprint_id")
    .notNull()
    .references(() => blueprints.id),
  previousContent: text("previous_content").notNull(),
  newContent: text("new_content").notNull(),
  reason: text("reason").notNull(),
  triggerCommitSha: text("trigger_commit_sha"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const foundations = pgTable("foundations", {
  id: uuid("id").defaultRandom().primaryKey(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id),
  rule: text("rule").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

/**
 * Foundation rule results (Phase 3 Foundation, migrated in 0007).
 *
 * Replaced the original keyword matcher's rows: the deterministic engine
 * writes one open record per breached rule plus a lifecycle trail
 * (open -> satisfied/closed/superseded). Rows carry the verdict, the method
 * that produced it (deterministic | ai), minimal supportable evidence, and
 * the matched files. "Insufficient Evidence" verdicts are never persisted as
 * violations (they are reported but do not alert).
 */
export const foundationViolations = pgTable(
  "foundation_violations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id),
    foundationId: uuid("foundation_id").references(() => foundations.id),
    snapshotId: uuid("snapshot_id").references(() => snapshots.id),
    commitSha: text("commit_sha").notNull(),
    rule: text("rule").notNull(),
    status: text("status").notNull().default("open"),
    verdict: text("verdict").notNull().default("violated"),
    method: text("method").notNull().default("deterministic"),
    summary: text("summary"),
    matchedFiles: jsonb("matched_files"),
    evidence: jsonb("evidence"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("foundation_violations_one_open_idx").on(t.foundationId).where(sql`status = 'open'`)],
);

export const snapshots = pgTable("snapshots", {
  id: uuid("id").defaultRandom().primaryKey(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id),
  commitSha: text("commit_sha").notNull(),
  deploymentId: text("deployment_id"),
  metadata: jsonb("metadata"),
  capturedAt: timestamp("captured_at").defaultNow().notNull(),
});

/** Normalized commit metadata for a project (Phase 2 As-Built / Inspect). */
export const commits = pgTable(
  "commits",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id),
    sha: text("sha").notNull(),
    message: text("message").notNull(),
    author: text("author").notNull(),
    committedAt: timestamp("committed_at").notNull(),
    branch: text("branch").notNull(),
    changedFiles: text("changed_files").array(),
    rawUrl: text("raw_url"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("commits_project_sha_idx").on(t.projectId, t.sha)],
);

/** Normalized Vercel deployments for a project (Phase 2 As-Built). */
export const deployments = pgTable(
  "deployments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id),
    externalId: text("external_id").notNull(),
    state: text("state").notNull(),
    environment: text("environment"),
    url: text("url"),
    commitSha: text("commit_sha"),
    deployedAt: timestamp("deployed_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("deployments_project_external_idx").on(t.projectId, t.externalId)],
);

/** Normalized Sentry error groups for a project (Phase 2 Runtime Error). */
export const errorGroups = pgTable(
  "error_groups",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id),
    externalId: text("external_id").notNull(),
    title: text("title").notNull(),
    level: text("level"),
    eventCount: integer("event_count").notNull().default(0),
    release: text("release"),
    status: text("status"),
    permalink: text("permalink"),
    firstSeenAt: timestamp("first_seen_at"),
    lastSeenAt: timestamp("last_seen_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("error_groups_project_external_idx").on(t.projectId, t.externalId)],
);

/** Ledger of received provider webhooks (audit + idempotency, Phase 2). */
export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    provider: text("provider").notNull(),
    eventType: text("event_type").notNull(),
    externalId: text("external_id").notNull(),
    payload: jsonb("payload"),
    status: text("status").notNull().default("received"),
    error: text("error"),
    processedAt: timestamp("processed_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("webhook_events_provider_external_idx").on(t.provider, t.externalId)],
);

export const inspections = pgTable("inspections", {
  id: uuid("id").defaultRandom().primaryKey(),
  deviationId: uuid("deviation_id").references(() => deviations.id),
  projectId: uuid("project_id").references(() => projects.id),
  commitSha: text("commit_sha"),
  source: text("source").notNull().default("drift"),
  traceGraph: jsonb("trace_graph"),
  resolved: boolean("resolved").notNull().default(false),
  resolvedReason: text("resolved_reason"),
  resolvedAt: timestamp("resolved_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const deviations = pgTable("deviations", {
  id: uuid("id").defaultRandom().primaryKey(),
  snapshotId: uuid("snapshot_id")
    .notNull()
    .references(() => snapshots.id),
  score: doublePrecision("score").notNull(),
  thresholdExceeded: boolean("threshold_exceeded").notNull().default(false),
  /** Comparison method actually used to compute this score (M5 consistency fix). */
  method: text("method").notNull().default("lexical"),
  triggeredInspectionId: uuid("triggered_inspection"),
});

/**
 * Embedding cache for the M5 Deviation rework (docs/16 decision 7).
 * A deterministic content hash keys each row so a blueprint or commit message
 * is embedded at most once per model — bounding OpenAI cost across syncs.
 */
export const deviationEmbeddings = pgTable(
  "deviation_embeddings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    model: text("model").notNull(),
    dim: integer("dim").notNull(),
    contentHash: text("content_hash").notNull(),
    vector: vector("vector", { dimensions: 2048 }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("deviation_embeddings_model_content_idx").on(t.model, t.contentHash)],
);

export const connectorCredentials = pgTable("connector_credentials", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  provider: text("provider").notNull(),
  accessToken: text("access_token").notNull(),
  refreshToken: text("refresh_token"),
  config: jsonb("config"),
});

/**
 * Per-user Stripe subscription record (Phase 4 M3). Free is an
 * application-level plan with no Stripe record; only the paid Pro
 * subscription produces a row here. Authorization is enforced in
 * lib/db/access via ownership helpers, matching the rest of the app.
 */
export const userSubscriptions = pgTable(
  "user_subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull(),
    stripeCustomerId: text("stripe_customer_id"),
    stripeSubscriptionId: text("stripe_subscription_id").notNull(),
    stripePriceId: text("stripe_price_id"),
    status: text("status").notNull().default("incomplete"),
    currentPeriodStart: timestamp("current_period_start"),
    currentPeriodEnd: timestamp("current_period_end"),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("user_subscriptions_subscription_idx").on(t.stripeSubscriptionId),
    index("user_subscriptions_user_idx").on(t.userId),
    index("user_subscriptions_customer_idx").on(t.stripeCustomerId),
  ],
);