"use server";

import { z } from "zod";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { workspaces } from "@/lib/db/schema";
import { requireUserId } from "./auth";
import { getOwnedWorkspaceOrNull, getOwnedWorkspaces } from "@/lib/db/access";
import { trackEvent } from "@/lib/analytics/server";
import { APP_EVENTS } from "@/lib/analytics/events";

const CreateWorkspaceSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(100),
});

export async function createWorkspaceAction(input: { name: string }) {
  const userId = await requireUserId();
  const parsed = CreateWorkspaceSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const [workspace] = await db
    .insert(workspaces)
    .values({ name: parsed.data.name, ownerId: userId })
    .returning();

  await trackEvent(APP_EVENTS.WORKSPACE_CREATED, {}, userId);
  revalidatePath("/projects");
  return { ok: true as const, workspace: { id: workspace.id, name: workspace.name } };
}

export async function listWorkspacesAction() {
  const userId = await requireUserId();
  const rows = await getOwnedWorkspaces(userId);
  return rows.map((w) => ({
    id: w.id,
    name: w.name,
    createdAt: w.createdAt.toISOString(),
  }));
}

export async function getWorkspaceAction(workspaceId: string) {
  const userId = await requireUserId();
  const workspace = await getOwnedWorkspaceOrNull(userId, workspaceId);
  if (!workspace) return null;
  return { id: workspace.id, name: workspace.name, createdAt: workspace.createdAt.toISOString() };
}

const RenameWorkspaceSchema = z.object({
  workspaceId: z.string().uuid(),
  name: z.string().trim().min(1, "Name is required.").max(100),
});

export async function renameWorkspaceAction(input: { workspaceId: string; name: string }) {
  const userId = await requireUserId();
  const parsed = RenameWorkspaceSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const workspace = await getOwnedWorkspaceOrNull(userId, parsed.data.workspaceId);
  if (!workspace) return { ok: false as const, error: "Workspace not found." };

  await db
    .update(workspaces)
    .set({ name: parsed.data.name })
    .where(eq(workspaces.id, workspace.id));

  revalidatePath("/settings");
  revalidatePath("/projects");
  return { ok: true as const, workspace: { id: workspace.id, name: parsed.data.name } };
}