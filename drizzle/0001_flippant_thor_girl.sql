-- Row Level Security (RLS) for all Veben tables (docs/06 §3, docs/08 §2).
-- Ownership model: each table is reachable from the owning workspace.
-- Owner = the auth.uid() that owns the workspace (workspaces.owner_id).

ALTER TABLE "public"."workspaces" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."projects" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."blueprints" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."revisions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."foundations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."snapshots" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."deviations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."inspections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."connector_credentials" ENABLE ROW LEVEL SECURITY;

-- workspaces (direct owner)
CREATE POLICY "workspaces_owner_select"
  ON "public"."workspaces" FOR SELECT USING ("owner_id" = auth.uid());
CREATE POLICY "workspaces_owner_insert"
  ON "public"."workspaces" FOR INSERT WITH CHECK ("owner_id" = auth.uid());
CREATE POLICY "workspaces_owner_update"
  ON "public"."workspaces" FOR UPDATE USING ("owner_id" = auth.uid());
CREATE POLICY "workspaces_owner_delete"
  ON "public"."workspaces" FOR DELETE USING ("owner_id" = auth.uid());

-- projects (via workspace owner)
CREATE POLICY "projects_owner_all"
  ON "public"."projects" FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM "public"."workspaces" w
      WHERE w."id" = "projects"."workspace_id" AND w."owner_id" = auth.uid()
    )
  );

-- blueprints (via project -> workspace owner)
CREATE POLICY "blueprints_owner_all"
  ON "public"."blueprints" FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM "public"."projects" p
      JOIN "public"."workspaces" w ON w."id" = p."workspace_id"
      WHERE p."id" = "blueprints"."project_id" AND w."owner_id" = auth.uid()
    )
  );

-- revisions (via blueprint -> project -> workspace owner)
CREATE POLICY "revisions_owner_all"
  ON "public"."revisions" FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM "public"."blueprints" b
      JOIN "public"."projects" p ON p."id" = b."project_id"
      JOIN "public"."workspaces" w ON w."id" = p."workspace_id"
      WHERE b."id" = "revisions"."blueprint_id" AND w."owner_id" = auth.uid()
    )
  );

-- foundations (via project -> workspace owner)
CREATE POLICY "foundations_owner_all"
  ON "public"."foundations" FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM "public"."projects" p
      JOIN "public"."workspaces" w ON w."id" = p."workspace_id"
      WHERE p."id" = "foundations"."project_id" AND w."owner_id" = auth.uid()
    )
  );

-- snapshots (via project -> workspace owner)
CREATE POLICY "snapshots_owner_all"
  ON "public"."snapshots" FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM "public"."projects" p
      JOIN "public"."workspaces" w ON w."id" = p."workspace_id"
      WHERE p."id" = "snapshots"."project_id" AND w."owner_id" = auth.uid()
    )
  );

-- deviations (via snapshot -> project -> workspace owner)
CREATE POLICY "deviations_owner_all"
  ON "public"."deviations" FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM "public"."snapshots" s
      JOIN "public"."projects" p ON p."id" = s."project_id"
      JOIN "public"."workspaces" w ON w."id" = p."workspace_id"
      WHERE s."id" = "deviations"."snapshot_id" AND w."owner_id" = auth.uid()
    )
  );

-- inspections (via deviation -> snapshot -> project -> workspace owner)
CREATE POLICY "inspections_owner_all"
  ON "public"."inspections" FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM "public"."deviations" d
      JOIN "public"."snapshots" s ON s."id" = d."snapshot_id"
      JOIN "public"."projects" p ON p."id" = s."project_id"
      JOIN "public"."workspaces" w ON w."id" = p."workspace_id"
      WHERE d."id" = "inspections"."deviation_id" AND w."owner_id" = auth.uid()
    )
  );

-- connector_credentials (via workspace owner)
CREATE POLICY "connector_credentials_owner_all"
  ON "public"."connector_credentials" FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM "public"."workspaces" w
      WHERE w."id" = "connector_credentials"."workspace_id" AND w."owner_id" = auth.uid()
    )
  );