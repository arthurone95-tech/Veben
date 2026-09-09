/**
 * Approved product-level analytics events (docs/16 §6, M2 PostHog).
 *
 * Privacy contract: these are the ONLY event names the app may send. Event
 * properties never include source code, secrets, credentials, raw prompts,
 * reasoning, Blueprint content, file paths, workspace/project names, or
 * user email addresses.
 */
export const APP_EVENTS = {
  PAGEVIEW: "pageview",
  WORKSPACE_CREATED: "workspace_created",
  PROJECT_CREATED: "project_created",
  BLUEPRINT_LOCKED: "blueprint_locked",
  BLUEPRINT_REVISION: "blueprint_revision",
  GITHUB_SYNC: "github_sync",
  ASBUILT_CAPTURE: "asbuilt_capture",
  INSPECT_LAUNCHED: "inspect_launched",
  INSPECTION_RESOLVED: "inspection_resolved",
  CONNECTOR_CONNECTED: "connector_connected",
  CONNECTOR_REVOKED: "connector_revoked",
  FOUNDATION_RULE_ADDED: "foundation_rule_added",
  FOUNDATION_RULE_TOGGLED: "foundation_rule_toggled",
  FOUNDATION_RULE_DELETED: "foundation_rule_deleted",
  REVISION_SUGGESTION_REQUESTED: "revision_suggestion_requested",
  REVISION_SUGGESTION_APPLIED: "revision_suggestion_applied",
} as const;

export type AppEvent = (typeof APP_EVENTS)[keyof typeof APP_EVENTS];