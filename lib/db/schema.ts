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
 *
 * One row is one *breach cycle* (Group B, migration 0009). Detection and
 * resolution are deliberately separated, because the original defect was a
 * single column meaning both "the commit that broke the rule" and "the commit
 * that fixed it":
 *
 *   detection (immutable)          resolution (proof-bearing)
 *   -------------------------     ---------------------------------
 *   detectedAt                    resolvedAt
 *   firstCommitSha (never moves)  resolvedBy
 *   detectionSnapshotId           resolutionCommitSha
 *   verdict/method/summary        resolutionMethod
 *   evidence/matchedFiles         resolutionEvidence / resolutionNote
 *
 * `status` keeps `satisfied` as a *detection* state and adds `resolved` as a
 * distinct, proof-bearing state. A legacy `satisfied` row is never relabelled
 * `resolved`: absence of proof is recorded as absence, not invented. So a
 * violation is resolved only when it is `resolved` **and** carries a
 * `resolvedAt` with a `resolutionMethod`.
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

    // --- detection anchor: written once, never rewritten -------------------
    /** When this cycle was first detected. Backfilled from `created_at`. */
    detectedAt: timestamp("detected_at").notNull().defaultNow(),
    /** The commit that first breached the rule. Never overwritten. */
    firstCommitSha: text("first_commit_sha"),
    /** The most recent commit that still breaches the rule. */
    latestCommitSha: text("latest_commit_sha"),
    /**
     * The snapshot that detected this cycle. Split from `snapshotId` because
     * `snapshotId` tracks the latest scan, so it drifts away from the breach
     * and cannot serve as the detection anchor (docs/20 D10).
     */
    detectionSnapshotId: uuid("detection_snapshot_id").references(() => snapshots.id),
    /**
     * Which breach cycle this row belongs to, counted per rule from 1. A reopen
     * does not rewrite this row: it starts a *new* row with the next number, so
     * the previous cycle's evidence and resolution proof stay intact (D2).
     */
    cycle: integer("cycle").notNull().default(1),

    // --- resolution proof: written only by a resolution pass ----------------
    /** When this cycle was resolved. Null while the cycle is open. */
    resolvedAt: timestamp("resolved_at"),
    /** `current_state` or `user:<id>`. */
    resolvedBy: text("resolved_by"),
    /** The commit whose scan triggered the resolution attempt. */
    resolutionCommitSha: text("resolution_commit_sha"),
    /** The snapshot whose scan triggered the resolution attempt. */
    resolutionSnapshotId: uuid("resolution_snapshot_id").references(() => snapshots.id),
    /** `current_state` or `human`. */
    resolutionMethod: text("resolution_method"),
    /** The proof, including the examined path set. Never raw file content. */
    resolutionEvidence: jsonb("resolution_evidence"),
    /** Required human reason for a manual resolution. */
    resolutionNote: text("resolution_note"),
  },
  (t) => [
    // One open row per rule is the actionability invariant. Never relaxed.
    uniqueIndex("foundation_violations_one_open_idx").on(t.foundationId).where(sql`status = 'open'`),
    // Adopted, not created: this index was created by drizzle/0003 but was
    // never declared here, so no snapshot knew about it and the next
    // `db:generate` would have tried to create a duplicate (docs/14 #72).
    // Every project-scoped read filters project_id and orders by created_at
    // (lib/actions/foundation.ts, history.ts, sync.ts), so the definition is
    // kept exactly as it is and only the ownership changes.
    index("foundation_violations_project_created_idx").on(t.projectId, t.createdAt),
    // Serves the resolved and historical lists, which filter on status.
    index("foundation_violations_project_status_idx").on(t.projectId, t.status),
  ],
);

/**
 * Append-only breach-cycle log (Group B, migration 0010).
 *
 * This is what makes `open -> resolved -> open` non-destructive: the previous
 * cycle's detection evidence, resolution proof and reopen reason all stay
 * readable after a rule breaches again. Every lifecycle transition appends one
 * row in the same transaction as the violation update, so a violation and its
 * history can never disagree.
 */
export const foundationViolationEvents = pgTable(
  "foundation_violation_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    violationId: uuid("violation_id")
      .notNull()
      .references(() => foundationViolations.id),
    /** Carried so project-scoped reads need no join through violations. */
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id),
    /** Which breach cycle this event belongs to. */
    cycle: integer("cycle").notNull().default(1),
    /** detected | resolution_attempted | resolved | reopened | superseded */
    event: text("event").notNull(),
    /** The commit involved, when there is one. */
    commitSha: text("commit_sha"),
    /** Detection or resolution method. */
    method: text("method"),
    /** Event-specific proof. Never raw file content. */
    evidence: jsonb("evidence"),
    /** Human note, e.g. the required resolution reason. */
    note: text("note"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    // The history read path: one cycle's events in order.
    index("foundation_violation_events_violation_idx").on(t.violationId, t.createdAt),
    // Project-scoped history read without joining violations.
    index("foundation_violation_events_project_idx").on(t.projectId, t.createdAt),
  ],
);
/**
 * A capture is taken from one of two sources (docs/14 #105):
 *
 *   production  the canonical source of truth. Every canonical reader
 *               (As-Built, Deviation, Drift, Inspect, History, Foundation) reads
 *               production snapshots only.
 *   inspection  an explicitly selected, request-scoped analysis of another ref.
 *               It is stored with the ref it came from and is never allowed to
 *               become the project's latest production state.
 *
 * Existing rows default to `production`, so the migration that adds these
 * columns is additive and canonical reads keep their exact prior meaning.
 */
export const snapshots = pgTable(
  "snapshots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id),
    commitSha: text("commit_sha").notNull(),
    deploymentId: text("deployment_id"),
    metadata: jsonb("metadata"),
    /** `production` | `inspection`. Canonical reads filter to `production`. */
    source: text("source").notNull().default("production"),
    /** The explicit inspection ref this capture came from. Null for production. */
    sourceRef: text("source_ref"),
    capturedAt: timestamp("captured_at").defaultNow().notNull(),
  },
  (t) => [
    // The canonical "latest production snapshot" read and the inspection
    // "latest snapshot for this ref" read both filter project + source (and,
    // for inspection, sourceRef is carried by the row but resolved after).
    index("snapshots_project_source_captured_idx").on(t.projectId, t.source, t.capturedAt),
  ],
);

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