import type { OrganizationRole } from "@/lib/auth/roles";

/**
 * Rechten per gebruiker: per onderdeel geen toegang, bekijken of bewerken.
 *
 * De rol is de snelle startkeuze; een eigenaar of administrator kan per
 * gebruiker afwijken (organization_members.permissions). Eigenaar en
 * administrator mogen altijd alles. Een agent heeft eigen, strengere regels
 * (agent-routes.ts) en valt hier buiten.
 *
 * De database dwingt dezelfde rechten af, zie de migratie
 * 202701020014_member_rights.sql. Wijzig je hier een rol of onderdeel, wijzig
 * dan ook member_right() in de database.
 */
export const rightAreas = [
  "sales",
  "purchasing",
  "products",
  "inventory",
  "finance",
  "reports",
  "ai_studio",
  "settings",
] as const;

export type RightArea = (typeof rightAreas)[number];
export type RightLevel = "none" | "view" | "edit";
export type Rights = Record<RightArea, RightLevel>;

export const rightLevels: RightLevel[] = ["none", "view", "edit"];

export const rightLevelLabels: Record<RightLevel, string> = {
  none: "Geen toegang",
  view: "Bekijken",
  edit: "Bewerken",
};

export const rightAreaLabels: Record<RightArea, { label: string; description: string }> = {
  sales: { label: "Verkoop", description: "Orders, klanten en retouren" },
  purchasing: { label: "Inkoop", description: "Inkooporders, leveranciers en productie" },
  products: { label: "Producten", description: "Artikelen, collecties, stamgegevens en prijzen" },
  inventory: { label: "Voorraad", description: "Voorraad, magazijn, ontvangsten en leveringen" },
  finance: { label: "Financieel", description: "Facturen, debiteuren en Exact Online" },
  reports: { label: "Rapportages", description: "Omzet, facturen en verkoopcijfers" },
  ai_studio: { label: "AI Studio", description: "Packshots, kleuren en modelfoto's" },
  settings: { label: "Instellingen", description: "Bedrijfsgegevens en documenten" },
};

function rights(values: Partial<Rights>): Rights {
  return Object.fromEntries(rightAreas.map((area) => [area, values[area] ?? "none"])) as Rights;
}

function all(level: RightLevel): Rights {
  return Object.fromEntries(rightAreas.map((area) => [area, level])) as Rights;
}

export const roleRights: Record<OrganizationRole, Rights> = {
  owner: all("edit"),
  admin: all("edit"),
  sales: rights({ sales: "edit", products: "view", inventory: "view" }),
  purchasing: rights({
    sales: "view",
    purchasing: "edit",
    products: "edit",
    inventory: "view",
    ai_studio: "edit",
  }),
  warehouse: rights({ sales: "view", purchasing: "view", products: "view", inventory: "edit" }),
  finance: rights({ sales: "view", purchasing: "view", finance: "edit", reports: "view" }),
  read_only: all("view"),
  agent: all("none"),
};

export function hasFixedRights(role: string) {
  return role === "owner" || role === "admin" || role === "agent";
}

function isLevel(value: unknown): value is RightLevel {
  return rightLevels.includes(value as RightLevel);
}

/** De rechten van een gebruiker: de afwijkingen, aangevuld met de rol. */
export function resolveRights(role: string, permissions: unknown): Rights {
  const base = roleRights[role as OrganizationRole] ?? all("none");
  if (hasFixedRights(role) || !permissions || typeof permissions !== "object") return base;
  const custom = permissions as Record<string, unknown>;
  return Object.fromEntries(
    rightAreas.map((area) => [area, isLevel(custom[area]) ? custom[area] : base[area]]),
  ) as Rights;
}

export function canView(value: Rights, areas: readonly RightArea[]) {
  return areas.some((area) => value[area] !== "none");
}

export function canEdit(value: Rights, areas: readonly RightArea[]) {
  return areas.some((area) => value[area] === "edit");
}

/** Wie een soort gedeelde gegevens mag opslaan; gelijk aan de database
 * (shared_state_write_areas). */
export function sharedStateWriteAreas(key: string): RightArea[] {
  if (
    key.startsWith("stitch-erp-exact-") ||
    ["stitch-erp-reminder-log-v1", "fashion-erp-invoices"].includes(key)
  ) return ["finance"];
  if (key === "stitch-suppliers-v1") return ["purchasing"];
  if ([
    "stitch-number-series-v1",
    "stitch-communication-settings-v1",
    "stitch-erp-branding-v1",
    "stitch-erp-module-settings-v1",
    "stitch-erp-users-v1",
  ].includes(key)) return ["settings"];
  if (["stitch-master-data-v1", "fashion-erp-ean-pool-v1"].includes(key)) {
    return ["products", "purchasing", "settings"];
  }
  if ([
    "fashion-erp-pricing-scenarios-v1",
    "fashion-erp-channel-prices-v1",
    "fashion-erp-pricing-history-v1",
  ].includes(key)) return ["products", "settings"];
  if (["fashion-erp-product-media-v1", "stitch-ai-color-codes-v1"].includes(key)) {
    return ["products", "ai_studio"];
  }
  return ["sales", "purchasing", "products", "inventory", "finance", "ai_studio", "settings"];
}

type PageRule = { prefix: string; areas: RightArea[] };

// De langste passende regel geldt. Wat hier niet staat (dashboard, help,
// account) mag elke medewerker openen.
const pageRules: PageRule[] = [
  { prefix: "/verkoop", areas: ["sales"] },
  { prefix: "/verkoop/leveringen", areas: ["sales", "inventory"] },
  { prefix: "/klanten", areas: ["sales", "finance"] },
  { prefix: "/retouren", areas: ["sales", "inventory"] },
  { prefix: "/beschikbaarheid", areas: ["sales", "inventory"] },
  { prefix: "/inkoop", areas: ["purchasing"] },
  { prefix: "/inkoop/ontvangsten", areas: ["purchasing", "inventory"] },
  { prefix: "/ontvangsten", areas: ["purchasing", "inventory"] },
  { prefix: "/leveranciers", areas: ["purchasing"] },
  { prefix: "/supply-intelligence", areas: ["purchasing"] },
  { prefix: "/productie", areas: ["purchasing"] },
  { prefix: "/artikelen", areas: ["products"] },
  { prefix: "/collecties", areas: ["products"] },
  { prefix: "/voorraad", areas: ["inventory"] },
  { prefix: "/warehouse", areas: ["inventory"] },
  { prefix: "/facturen", areas: ["finance"] },
  { prefix: "/creditfacturen", areas: ["finance"] },
  { prefix: "/debiteuren", areas: ["finance"] },
  { prefix: "/rapportages", areas: ["reports"] },
  { prefix: "/ai-studio", areas: ["ai_studio"] },
  { prefix: "/systeemcontrole", areas: ["settings"] },
  { prefix: "/instellingen", areas: ["settings"] },
  { prefix: "/instellingen/stamgegevens", areas: ["products", "settings"] },
  { prefix: "/instellingen/ean-center", areas: ["products", "settings"] },
  { prefix: "/instellingen/import-center", areas: ["products", "settings"] },
  { prefix: "/instellingen/kanaalprijzen", areas: ["products", "settings"] },
  { prefix: "/instellingen/pricing-suite", areas: ["products", "settings"] },
  { prefix: "/instellingen/prijsanalyse", areas: ["products", "settings"] },
  { prefix: "/instellingen/prijshistorie", areas: ["products", "settings"] },
  { prefix: "/instellingen/prijslijsten", areas: ["products", "settings"] },
  { prefix: "/instellingen/prijzen-toekomst", areas: ["products", "settings"] },
  { prefix: "/instellingen/promoties", areas: ["products", "settings"] },
  { prefix: "/instellingen/voorraadlocaties", areas: ["inventory", "settings"] },
  { prefix: "/instellingen/exact-online", areas: ["finance", "settings"] },
];

// Pagina's om iets te maken of te wijzigen: daarvoor is bewerken nodig.
const editPages: { pattern: RegExp; areas?: RightArea[] }[] = [
  { pattern: /^\/verkoop\/[^/]+\/leveren$/, areas: ["sales", "inventory"] },
  { pattern: /\/(nieuw|bewerken)$/ },
  { pattern: /^\/artikelen\/import$/ },
];

function pageRule(pathname: string) {
  return pageRules
    .filter((rule) => pathname === rule.prefix || pathname.startsWith(`${rule.prefix}/`))
    .sort((a, b) => b.prefix.length - a.prefix.length)[0];
}

export function mayOpenPage(value: Rights, pathname: string) {
  const edit = editPages.find((rule) => rule.pattern.test(pathname));
  const rule = pageRule(pathname);
  if (edit?.areas) return canEdit(value, edit.areas);
  if (!rule) return true;
  return edit ? canEdit(value, rule.areas) : canView(value, rule.areas);
}

/** Mag de gebruiker op deze pagina alleen kijken? */
export function isViewOnlyPage(value: Rights, pathname: string) {
  const rule = pageRule(pathname);
  return Boolean(rule) && canView(value, rule.areas) && !canEdit(value, rule.areas);
}

// Wie een API-route mag gebruiken om iets te wijzigen; de eerste passende
// regel geldt. "iedereen" = de route regelt het zelf of wijzigt niets.
export const apiWriteRules: { pattern: RegExp; areas: readonly RightArea[] | "iedereen" }[] = [
  // Eigen account, en vragen die niets opslaan.
  { pattern: /^\/api\/account\//, areas: "iedereen" },
  { pattern: /^\/api\/stitch-assistant$/, areas: "iedereen" },
  { pattern: /^\/api\/pricing\/resolve$/, areas: "iedereen" },
  // Gedeelde bedrijfsdata: de database bepaalt per soort gegevens wie mag opslaan.
  { pattern: /^\/api\/(shared-state|cloud-storage|number-series\/claim|email\/send)$/, areas: rightAreas },
  { pattern: /^\/api\/sales-orders\/[^/]+\/(deliver|allocate)$/, areas: ["sales", "inventory"] },
  { pattern: /^\/api\/sales-orders(\/|$)/, areas: ["sales"] },
  { pattern: /^\/api\/customers\/[^/]+\/portal-users(\/|$)/, areas: ["sales"] },
  { pattern: /^\/api\/(customers|customer-portal)(\/|$)/, areas: ["sales", "finance"] },
  { pattern: /^\/api\/purchase-orders\/[^/]+\/receive$/, areas: ["purchasing", "inventory"] },
  { pattern: /^\/api\/(purchase-orders|purchase-demand|suppliers)(\/|$)/, areas: ["purchasing"] },
  { pattern: /^\/api\/(articles|master-data)(\/|$)/, areas: ["products"] },
  { pattern: /^\/api\/pricing\/price-agreements(\/|$)/, areas: ["products", "sales"] },
  { pattern: /^\/api\/pricing(\/|$)/, areas: ["products"] },
  { pattern: /^\/api\/media(\/|$)/, areas: ["products", "ai_studio"] },
  { pattern: /^\/api\/ai-studio(\/|$)/, areas: ["ai_studio"] },
  { pattern: /^\/api\/stock(\/|$)/, areas: ["inventory"] },
  { pattern: /^\/api\/(invoices|invoicing)(\/|$)/, areas: ["finance"] },
  // Deze routes controleren zelf op eigenaar of administrator.
  { pattern: /^\/api\/(members|agencies|portal-settings|sales-terms|shopify)(\/|$)/, areas: ["settings"] },
];

/** Lezen regelt de database; hier gaat het om wijzigen. */
export function mayCallApi(value: Rights, pathname: string, method: string) {
  if (["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase())) return true;
  const rule = apiWriteRules.find((item) => item.pattern.test(pathname));
  if (rule?.areas === "iedereen") return true;
  return canEdit(value, rule?.areas ?? rightAreas);
}
