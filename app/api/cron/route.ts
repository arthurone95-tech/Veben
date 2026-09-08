import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "crypto";import { inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { connectorCredentials, projects } from "@/lib/db/schema";
import { captureProjectSnapshot } from "@/lib/engine/capture";
import { maybeAutoInspect } from "@/lib/engine/inspect";

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  const provided = Buffer.from(header.replace(/^Bearer\s+/i, ""), "utf8");
  const expected = Buffer.from(secret, "utf8");
  if (provided.length !== expected.length) return false;
  return timingSafeEqual(provided, expected);
}

/** Vercel Cron: scheduled As-Built capture across connected projects. */
export async function GET(request: NextRequest): Promise<Response> {
  if (!authorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const target = request.nextUrl.searchParams.get("project");
  let projectIds: string[];
  if (target) {
    projectIds = [target];
  } else {
    const creds = await db.select().from(connectorCredentials);
    const workspaceIds = Array.from(new Set(creds.map((c) => c.workspaceId)));
    if (workspaceIds.length === 0) return NextResponse.json({ captured: 0, projects: 0 });
    const rows = await db.select({ id: projects.id }).from(projects).where(inArray(projects.workspaceId, workspaceIds));
    projectIds = rows.map((r) => r.id);
  }

  let captured = 0;
  const results: { projectId: string; ok: boolean; code?: string }[] = [];
  for (const projectId of projectIds) {
    const result = await captureProjectSnapshot(projectId);
    if (result.ok) {
      captured++;
      await maybeAutoInspect(projectId);
    }
    results.push({ projectId, ok: result.ok, code: result.code });
  }

  return NextResponse.json({ captured, projects: projectIds.length, results });
}