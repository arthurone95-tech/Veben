import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getUser } from "@/lib/supabase/server";
import { getOwnedWorkspaceOrNull } from "@/lib/db/access";
import { githubConnector, GITHUB_SCOPES } from "@/lib/connectors/github";

const STATE_COOKIE = "veben_gh_oauth_state";

/** Start the app-owned GitHub OAuth flow for a workspace (docs/04, design §3.6). */
export async function GET(request: Request) {
  const user = await getUser();
  if (!user) return NextResponse.redirect(new URL("/login", request.url));

  const { searchParams, origin } = new URL(request.url);
  const workspaceId = searchParams.get("ws");
  if (!workspaceId) return NextResponse.redirect(new URL("/connections", request.url));

  const workspace = await getOwnedWorkspaceOrNull(user.id, workspaceId);
  if (!workspace) return NextResponse.redirect(new URL("/connections", request.url));

  const clientId = process.env.GITHUB_CLIENT_ID;
  if (!clientId) {
    return NextResponse.redirect(
      new URL("/connections?error=not_configured", request.url),
    );
  }

  const state = randomBytes(24).toString("hex");
  const cookieStore = await cookies();
  cookieStore.set(
    STATE_COOKIE,
    JSON.stringify({ state, workspaceId }),
    {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 600,
    },
  );

  const redirectUri = `${origin}/api/connectors/github/oauth/callback`;
  const { url } = await githubConnector.authenticate({
    clientId,
    redirectUri,
    state,
    scopes: [...GITHUB_SCOPES],
  });
  return NextResponse.redirect(url);
}