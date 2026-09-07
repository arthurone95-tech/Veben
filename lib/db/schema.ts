import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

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
});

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

export const inspections = pgTable("inspections", {
  id: uuid("id").defaultRandom().primaryKey(),
  deviationId: uuid("deviation_id")
    .notNull()
    .references(() => deviations.id),
  traceGraph: jsonb("trace_graph"),
  resolved: boolean("resolved").notNull().default(false),
});

export const deviations = pgTable("deviations", {
  id: uuid("id").defaultRandom().primaryKey(),
  snapshotId: uuid("snapshot_id")
    .notNull()
    .references(() => snapshots.id),
  score: doublePrecision("score").notNull(),
  thresholdExceeded: boolean("threshold_exceeded").notNull().default(false),
  triggeredInspectionId: uuid("triggered_inspection"),
});

export const connectorCredentials = pgTable("connector_credentials", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id")
    .notNull()
    .references(() => workspaces.id),
  provider: text("provider").notNull(),
  accessToken: text("access_token").notNull(),
  refreshToken: text("refresh_token"),
});