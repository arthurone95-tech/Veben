"use server";

import { eq, and } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { connectorCredentials } from "@/lib/db/schema";
import { requireUserId } from "./auth";
import { getOwnedWorkspaceOrNull } from "@/lib/db/access";
import { encryptSecret, decryptSecret } from "@/lib/connectors/credentials";
import { verifyVercelToken, listVercelProjects } from "@/lib/connectors/vercel";
import { verifySentryToken, listSentryProjects } from "@/lib/connectors/sentry";
import { githubConnector } from "@/lib/connectors/github";
import { friendlyProviderMessage } from "@/lib/connectors/errors";
import { trackEvent } from "@/lib/analytics/server";
import { APP_EVENTS } from "@/lib/analytics/events";

export type ProviderName = "github" | "vercel" | "sentry";

export interface ProviderStatus {
  provider: ProviderName;
  connected: boolean;
  account: { login: string; avatarUrl: string | null } | null;
  health: "ok" | "unavailable";
  config: Record<string, unknown> | null;
}

const PROVIDERS: ProviderName[] = ["github", "vercel", "sentry"];

/** Status of every provider for a workspace (docs/07 status endpoint). */
export async function getConnectionsAction(workspaceId: string): Promise<ProviderStatus[]> {
  const userId = await requireUserId();
  const workspace = await getOwnedWorkspaceOrNull(userId, workspaceId);
  if (!workspace) return PROVIDERS.map((p) => ({ provider: p, connected: false, account: null, health: "unavailable", config: null }));

  const creds = await db.select().from(connectorCredentials).where(eq(connectorCredentials.workspaceId, workspaceId));

  const statuses: ProviderStatus[] = await Promise.all(
    PROVIDERS.map(async (provider) => {
      const cred = creds.find((c) => c.provider === provider);
      if (!cred) return { provider, connected: false, account: null, health: "unavailable" as const, config: null };

      let account: { login: string; avatarUrl: string | null } | null = null;
      let health: "ok" | "unavailable" = "unavailable";
      try {
        const token = await decryptCred(cred.accessToken);
        const info =
          provider === "github"
            ? await githubConnector.fetchUser!(token)
            : provider === "vercel"
              ? await verifyVercelToken(token)
              : await verifySentryToken(token);
        account = { login: info.login, avatarUrl: info.avatarUrl ?? null };
        health = "ok";
      } catch {
        account = null;
        health = "unavailable";
      }
      return { provider, connected: true, account, health, config: (cred.config ?? null) as Record<string, unknown> | null };
    }),
  );

  return statuses;
}

async function decryptCred(payload: string): Promise<string> {
  return decryptSecret(payload);
}

/**
 * Verify a Vercel/Sentry token and persist it (replacing an existing one).
 * Populates config when a team/org is provided, and returns selectable targets.
 */
export async function probeProviderTokenAction(
  workspaceId: string,
  provider: Exclude<ProviderName, "github">,
  token: string,
  scope?: { teamId?: string; org?: string },
): Promise<
  | { ok: true; login: string; teams?: { id: string; slug: string; name: string }[]; orgs?: { slug: string; name: string }[]; projects?: { id: string; name: string }[] | { slug: string; name: string }[] }
  | { ok: false; error: string }
> {
  const userId = await requireUserId();
  const workspace = await getOwnedWorkspaceOrNull(userId, workspaceId);
  if (!workspace) return { ok: false, error: "Workspace not found." };

  try {
    if (provider === "vercel") {
      const info = await verifyVercelToken(token);
      let projects: { id: string; name: string }[] | undefined;
      if (scope?.teamId) projects = await listVercelProjects(token, scope.teamId);
      await upsertCredential(workspaceId, "vercel", token, scope?.teamId ? { teamId: scope.teamId } : null);
      await trackEvent(APP_EVENTS.CONNECTOR_CONNECTED, { provider: "vercel" }, userId);
      revalidatePath("/connections");
      return { ok: true, login: info.login, teams: info.teams, projects };
    }

    const info = await verifySentryToken(token);
    let projects: { slug: string; name: string }[] | undefined;
    if (scope?.org) projects = await listSentryProjects(token, scope.org);
    await upsertCredential(workspaceId, "sentry", token, scope?.org ? { org: scope.org } : null);
    await trackEvent(APP_EVENTS.CONNECTOR_CONNECTED, { provider: "sentry" }, userId);
    revalidatePath("/connections");
    return { ok: true, login: info.login, orgs: info.orgs, projects };
  } catch (err) {
    return { ok: false, error: friendlyProviderMessage(err, { provider }) };
  }
}

/** Finalize a provider's target scope (team/project or org/project). */
export async function setProviderConfigAction(
  workspaceId: string,
  provider: Exclude<ProviderName, "github">,
  config: Record<string, unknown>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const userId = await requireUserId();
  const workspace = await getOwnedWorkspaceOrNull(userId, workspaceId);
  if (!workspace) return { ok: false, error: "Workspace not found." };

  const cred = (await db.select().from(connectorCredentials).where(and(eq(connectorCredentials.workspaceId, workspaceId), eq(connectorCredentials.provider, provider))).limit(1))[0];
  if (!cred) return { ok: false, error: "Connect this provider first." };

  try {
    const token = await decryptCred(cred.accessToken);
    if (provider === "vercel") {
      await listVercelProjects(token, String(config.teamId ?? ""));
    } else {
      await listSentryProjects(token, String(config.org ?? ""));
    }
  } catch {
    return { ok: false, error: "Provider rejected the selected scope." };
  }

  await db
    .update(connectorCredentials)
    .set({ config: config as unknown as object })
    .where(eq(connectorCredentials.id, cred.id));
  revalidatePath("/connections");
  revalidatePath("/as-built");
  return { ok: true };
}

async function upsertCredential<T extends Record<string, unknown> | null>(
  workspaceId: string,
  provider: ProviderName,
  token: string,
  config: T,
): Promise<void> {
  const existing = (
    await db.select().from(connectorCredentials).where(and(eq(connectorCredentials.workspaceId, workspaceId), eq(connectorCredentials.provider, provider))).limit(1)
  )[0];
  const encrypted = await encryptSecret(token);
  if (existing) {
    await db
      .update(connectorCredentials)
      .set({ accessToken: encrypted, config: (config ?? undefined) as unknown as object | undefined })
      .where(eq(connectorCredentials.id, existing.id));
  } else {
    await db.insert(connectorCredentials).values({
      workspaceId,
      provider,
      accessToken: encrypted,
      config: (config ?? null) as unknown as object | null,
    });
  }
}

/** Revoke a single provider credential for a workspace (docs/15 §3.6). */
export async function revokeProviderAction(workspaceId: string, provider: ProviderName) {
  const userId = await requireUserId();
  const workspace = await getOwnedWorkspaceOrNull(userId, workspaceId);
  if (!workspace) return { ok: false as const, error: "Workspace not found." };

  await db
    .delete(connectorCredentials)
    .where(and(eq(connectorCredentials.workspaceId, workspaceId), eq(connectorCredentials.provider, provider)));
  await trackEvent(APP_EVENTS.CONNECTOR_REVOKED, { provider }, userId);
  revalidatePath("/connections");
  return { ok: true as const };
}