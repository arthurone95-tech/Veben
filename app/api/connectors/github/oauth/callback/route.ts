import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getUser } from "@/lib/supabase/server";
import { getOwnedWorkspaceOrNull } from "@/lib/db/access";
import { db } from "@/lib/db";
import { connectorCredentials } from "@/lib/db/schema";
import { githubConnector } from "@/lib/connectors/github";
import { encryptSecret } from "@/lib/connectors/credentials";
import { trackEvent } from "@/lib/analytics/server";
import { APP_EVENTS } from "@/lib/analytics/events";

const STATE_COOKIE = "veben_gh_oauth_state";

/** GitHub OAuth callback: verify state, exchange the code, encrypt the token (docs/08 §3). */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const error = searchParams.get("error");
  const state = searchParams.get("state");

  const cookieStore = await cookies();
  const pendingRaw = cookieStore.get(STATE_COOKIE)?.value;

  if (error || !code || !state || !pendingRaw) {
    cookieStore.delete(STATE_COOKIE);
    return NextResponse.redirect(new URL("/connections?error=oauth_failed", request.url));
  }

  let pending: { state: string; workspaceId: string };
  try {
    pending = JSON.parse(pendingRaw) as { state: string; workspaceId: string };
  } catch {
    cookieStore.delete(STATE_COOKIE);
    return NextResponse.redirect(new URL("/connections?error=oauth_failed", request.url));
  }

  if (pending.state !== state) {
    cookieStore.delete(STATE_COOKIE);
    return NextResponse.redirect(new URL("/connections?error=oauth_failed", request.url));
  }

  const user = await getUser();
  const workspace = user ? await getOwnedWorkspaceOrNull(user.id, pending.workspaceId) : null;
  if (!user || !workspace) {
    cookieStore.delete(STATE_COOKIE);
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const clientId = process.env.GITHUB_CLIENT_ID;
  const clientSecret = process.env.GITHUB_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    cookieStore.delete(STATE_COOKIE);
    return NextResponse.redirect(new URL("/connections?error=not_configured", request.url));
  }

  try {
    const { accessToken } = await githubConnector.exchangeCode!(code, {
      clientId,
      clientSecret,
      redirectUri: `${origin}/api/connectors/github/oauth/callback`,
      state,
      scopes: [],
    });
    const encrypted = await encryptSecret(accessToken);
    await db.transaction(async (tx) => {
      await tx
        .delete(connectorCredentials)
        .where(eq(connectorCredentials.workspaceId, pending.workspaceId));
      await tx
        .insert(connectorCredentials)
        .values({ workspaceId: pending.workspaceId, provider: "github", accessToken: encrypted });
    });
  } catch {
    cookieStore.delete(STATE_COOKIE);
    return NextResponse.redirect(new URL("/connections?error=oauth_failed", request.url));
  }

  await trackEvent(APP_EVENTS.CONNECTOR_CONNECTED, { provider: "github" }, user.id);
  cookieStore.delete(STATE_COOKIE);
  return NextResponse.redirect(
    new URL(`/connections?ws=${pending.workspaceId}&connected=1`, request.url),
  );
}