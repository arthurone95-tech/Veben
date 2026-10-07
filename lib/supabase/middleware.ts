import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { DEFAULT_LANDING_PATH } from "@/lib/utils/landing-path";
import { projectIdInPath } from "@/lib/utils/project-paths";
import { PERSISTED_PROJECT_COOKIE } from "@/lib/utils/project-cookie";

const THIRTY_DAYS = 30 * 24 * 60 * 60;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Records which project was last visited.
 *
 * This lives here rather than in the project layout because middleware and route
 * handlers are the only places allowed to write cookies during a request. A
 * layout is a render, and a Server Component cannot set one.
 *
 * The value is a preference, not a permission: every read of this cookie is
 * re-checked against the signed-in user's own projects before it is used, so a
 * forged value cannot widen access. Writing it from the unvalidated path segment
 * is therefore safe, and requiring the UUID shape keeps an arbitrary string out
 * of a cookie this application writes.
 */
function rememberVisitedProject(request: NextRequest, response: NextResponse): NextResponse {
  const projectId = projectIdInPath(request.nextUrl.pathname);
  if (!projectId || !UUID_PATTERN.test(projectId)) return response;

  response.cookies.set(PERSISTED_PROJECT_COOKIE, projectId, {
    path: "/",
    maxAge: THIRTY_DAYS,
    sameSite: "lax",
  });
  return response;
}

/** Supabase SSR session refresh + route protection (docs/08 §1). */
export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;
  const isAuthPage = pathname === "/login" || pathname === "/signup";
  const isProtected =
    // `/projects` also covers every `/projects/<projectId>/<section>` page.
    pathname.startsWith("/projects") ||
    pathname.startsWith("/overview") ||
    pathname.startsWith("/history") ||
    pathname.startsWith("/settings") ||
    // Legacy section-first paths. They immediately redirect into a
    // project-scoped route, and that redirect reads the user's projects, so
    // they need the same protection as their replacements.
    pathname.startsWith("/blueprint") ||
    pathname.startsWith("/drift") ||
    pathname.startsWith("/as-built") ||
    pathname.startsWith("/connections") ||
    pathname.startsWith("/api/connectors");

  if (isProtected && !user) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    const response = NextResponse.redirect(url);
    // Carry over any refreshed/rotated session cookies so a recovery or
    // refresh performed by getUser() is not dropped on the redirect.
    supabaseResponse.cookies.getAll().forEach((cookie) => response.cookies.set(cookie));
    return response;
  }
  if (isAuthPage && user) {
    const url = request.nextUrl.clone();
    url.pathname = DEFAULT_LANDING_PATH;
    const response = NextResponse.redirect(url);
    supabaseResponse.cookies.getAll().forEach((cookie) => response.cookies.set(cookie));
    return response;
  }

  // Applied last, after any redirect above has had its say: a bounced request
  // must not be recorded as a project visit.
  return rememberVisitedProject(request, supabaseResponse);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon.png|icon1.png|icon2.png|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};