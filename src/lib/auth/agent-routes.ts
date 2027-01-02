/**
 * Welke pagina's en API-routes een agent mag openen. Alles wat hier niet
 * staat, wordt in de proxy geweigerd (pagina's gaan naar /verkoop, API's
 * krijgen 403). De API-routes zelf beperken de gegevens daarna nog tot het
 * eigen agentschap, en de database doet dat ook.
 */

const agentPagePrefixes = [
  "/verkoop",
  "/klanten",
  "/beschikbaarheid",
  "/login",
  "/auth",
  "/account",
];

const agentApiRules: { prefix: string; methods?: string[]; exact?: boolean }[] = [
  { prefix: "/api/me" },
  { prefix: "/api/account/password", methods: ["POST"], exact: true },
  { prefix: "/api/articles", methods: ["GET"] },
  { prefix: "/api/customers" },
  { prefix: "/api/shared-state", methods: ["GET"] },
  { prefix: "/api/sales-orders" },
  { prefix: "/api/availability", methods: ["GET"] },
  { prefix: "/api/members", methods: ["GET"] },
  // De klant gaat bij de agent akkoord met deze voorwaarden.
  { prefix: "/api/sales-terms", methods: ["GET"], exact: true },
];

// Onderdelen van verkooporders die alleen de binnendienst mag gebruiken.
const agentApiBlocked = [
  /^\/api\/sales-orders\/[^/]+\/(allocate|deliver|decline-production)/,
];

export const AGENT_HOME = "/verkoop";

export function agentMayOpenPage(pathname: string) {
  return agentPagePrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function agentMayCallApi(pathname: string, method: string) {
  if (agentApiBlocked.some((pattern) => pattern.test(pathname))) return false;

  return agentApiRules.some(
    (rule) =>
      (pathname === rule.prefix || pathname.startsWith(`${rule.prefix}/`)) &&
      (!rule.methods || rule.methods.includes(method.toUpperCase())),
  );
}
