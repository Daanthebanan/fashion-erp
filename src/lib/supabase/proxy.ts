import { mayCallApi, mayOpenPage, resolveRights } from "@/lib/auth/rights";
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
  // Klantomgeving: inloggen (ook per bedrijf, zoals /portal/ophea).
  /^\/portal\/inloggen$/,
  // Logo van een bedrijf, voor mails en de inlogpagina.
  /^\/api\/portal\/logo\/[a-z0-9-]+$/,
];

// Onderdelen van de klantomgeving die een inlog vragen. Een ander enkel
// woord na /portal/ is de inlogpagina van een bedrijf.
const portalAppSegments = new Set([
  "collectie",
  "artikel",
  "geschiedenis",
  "account",
  "winkelmand",
  "openstaand",
  "levervoorwaarden",
  "taal",
  "uitloggen",
  "order",
]);

function isCompanyLoginPath(pathname: string) {
  const match = /^\/portal\/([a-z0-9][a-z0-9-]{1,39})$/.exec(pathname);
  return Boolean(match && !portalAppSegments.has(match[1]));
}

function isPublicPath(pathname: string) {
  return (
    publicPaths.some(
      (path) => pathname === path || pathname.startsWith(`${path}/`),
    ) ||
    publicPatterns.some((pattern) => pattern.test(pathname)) ||
    isCompanyLoginPath(pathname)
  );
}

function isPortalPath(pathname: string) {
  return (
    pathname === "/portal" ||
    pathname.startsWith("/portal/") ||
    pathname.startsWith("/api/portal/")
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
    // Wie zonder inlog op de voordeur komt, ziet eerst wat STiTch is.
    if (pathname === "/") {
      const welcomeUrl = request.nextUrl.clone();
      welcomeUrl.pathname = "/welkom";
      welcomeUrl.search = "";
      return NextResponse.redirect(welcomeUrl);
    }

    if (pathname.startsWith("/api/portal/")) {
      return NextResponse.json(
        { error: "Je sessie is verlopen. Log opnieuw in." },
        { status: 401 },
      );
    }

    const loginUrl = request.nextUrl.clone();
    // De klantomgeving heeft een eigen inlogpagina.
    loginUrl.pathname = isPortalPath(pathname) ? "/portal/inloggen" : "/login";
    loginUrl.search = "";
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
      // Alles, zodat dit ook werkt zolang de kolom permissions nog niet bestaat.
      .select("*")
      .eq("user_id", user.id)
      .eq("active", true);

    const roles = (memberships ?? []).map((row) => String(row.role));
    const isAgent = roles.length > 0 && roles.every((role) => role === "agent");

    // Een klant (geen medewerker of agent) mag alleen de klantomgeving
    // gebruiken. De database weigert hem daarnaast overal anders.
    if (
      !roles.length &&
      !isPortalPath(pathname) &&
      pathname !== "/login/wachtwoord" &&
      // Eigen wachtwoord wijzigen mag ook een klant (vanuit Mijn gegevens).
      pathname !== "/api/account/password"
    ) {
      const { data: portalRows } = await supabase
        .from("customer_portal_users")
        .select("id")
        .eq("user_id", user.id)
        .eq("active", true)
        .limit(1);

      if (portalRows?.length) {
        if (pathname.startsWith("/api/")) {
          return NextResponse.json(
            { error: "Deze gegevens zijn niet beschikbaar in de klantomgeving." },
            { status: 403 },
          );
        }
        const portalUrl = request.nextUrl.clone();
        portalUrl.pathname = "/portal";
        portalUrl.search = "";
        return NextResponse.redirect(portalUrl);
      }
    }

    // Een medewerker opent en wijzigt alleen wat binnen zijn rechten valt. De
    // database dwingt dit ook af; hier komt de duidelijke melding vandaan.
    if (roles.length && !isAgent && !isPortalPath(pathname)) {
      let membership = memberships![0];
      if (memberships!.length > 1) {
        const { data: preference } = await supabase
          .from("user_preferences")
          .select("active_organization_id")
          .eq("user_id", user.id)
          .maybeSingle();
        membership =
          memberships!.find(
            (row) => String(row.organization_id) === String(preference?.active_organization_id ?? ""),
          ) ?? membership;
      }
      const rights = resolveRights(String(membership.role), membership.permissions);

      if (pathname.startsWith("/api/")) {
        if (!mayCallApi(rights, pathname, request.method)) {
          return NextResponse.json(
            { error: "Je hebt geen rechten om dit te wijzigen. Vraag een eigenaar of administrator om toegang." },
            { status: 403 },
          );
        }
      } else if (!mayOpenPage(rights, pathname)) {
        const homeUrl = request.nextUrl.clone();
        homeUrl.pathname = "/";
        homeUrl.search = "?geen-toegang=1";
        return NextResponse.redirect(homeUrl);
      }
    }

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
