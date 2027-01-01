import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  AGENT_HOME,
  agentMayCallApi,
  agentMayOpenPage,
} from "@/lib/auth/agent-routes";

const publicPaths = ["/login", "/auth/callback", "/auth/confirm", "/welkom"];

// De orderportal: een klant zonder account opent een orderbevestiging via
// de link en de code uit de mail. Alleen de routes met een token zijn
// openbaar; een link maken (/api/customer-portal) vraagt wel een inlog.
const publicPatterns = [
  /^\/portal\/order\/[^/]+$/,
  /^\/api\/customer-portal\/[^/]+\/(verify|pdf|status|approve)$/,
];

function isPublicPath(pathname: string) {
  return (
    publicPaths.some(
      (path) => pathname === path || pathname.startsWith(`${path}/`),
    ) || publicPatterns.some((pattern) => pattern.test(pathname))
  );
}

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !key) {
    return response;
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });

        response = NextResponse.next({ request });

        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;

  if (!user && !isPublicPath(pathname)) {
    // Wie zonder inlog op de voordeur komt, ziet eerst wat Stitch is.
    if (pathname === "/") {
      const welcomeUrl = request.nextUrl.clone();
      welcomeUrl.pathname = "/welkom";
      welcomeUrl.search = "";
      return NextResponse.redirect(welcomeUrl);
    }

    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (user && pathname === "/login") {
    const dashboardUrl = request.nextUrl.clone();
    dashboardUrl.pathname = "/";
    dashboardUrl.search = "";
    return NextResponse.redirect(dashboardUrl);
  }

  // Agenten mogen alleen de verkoop- en beschikbaarheidsomgeving gebruiken.
  if (user && !isPublicPath(pathname)) {
    const { data: memberships } = await supabase
      .from("organization_members")
      .select("role")
      .eq("user_id", user.id)
      .eq("active", true);

    const roles = (memberships ?? []).map((row) => String(row.role));
    const isAgent = roles.length > 0 && roles.every((role) => role === "agent");

    if (isAgent) {
      if (pathname.startsWith("/api/")) {
        if (!agentMayCallApi(pathname, request.method)) {
          return NextResponse.json(
            { error: "Deze gegevens zijn niet beschikbaar voor agenten." },
            { status: 403 },
          );
        }
      } else if (!agentMayOpenPage(pathname)) {
        const homeUrl = request.nextUrl.clone();
        homeUrl.pathname = AGENT_HOME;
        homeUrl.search = "";
        return NextResponse.redirect(homeUrl);
      }
    }
  }

  return response;
}
