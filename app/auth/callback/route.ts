import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { DEFAULT_LANDING_PATH } from "@/lib/utils/landing-path";

const DEFAULT_TARGET = DEFAULT_LANDING_PATH;

/** Supabase OAuth PKCE callback (docs/08 §1). */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const error = searchParams.get("error");
  const next = searchParams.get("next");
  // Never honor an absolute or protocol-relative `next` from the URL.
  const target =
    next && next.startsWith("/") && !next.startsWith("//") ? next : DEFAULT_TARGET;

  // The provider reports an authorization error up front (e.g. user denied
  // access). Route to the login page so the form can surface the shared
  // `?error=auth` message instead of a silent bounce.
  if (error) {
    return NextResponse.redirect(`${origin}/login?error=auth`);
  }

  if (code) {
    const supabase = await createClient();
    const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
    if (!exchangeError) {
      return NextResponse.redirect(`${origin}${target}`);
    }
  }
  return NextResponse.redirect(`${origin}/login?error=auth`);
}