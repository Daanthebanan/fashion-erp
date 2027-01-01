import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { loadPricingData } from "@/lib/pricing/server";
import { resolveSalesPriceWith, safeMoney } from "@/lib/pricing/resolve";
import { isActiveVariant } from "@/lib/variant-activity";
import {
  normalizeLanguage,
  translator,
  type PortalLanguage,
  type Translate,
} from "@/lib/portal/i18n";

export const PORTAL_ORG_COOKIE = "stitch_portal_org";
export const PORTAL_LANG_COOKIE = "stitch_portal_lang";

export type PortalMembership = {
  organizationId: string;
  organizationName: string;
  slug: string;
  displayName: string;
  customerId: string;
  customerName: string;
  language: PortalLanguage;
};

export type PortalProfile = {
  organization: {
    id: string;
    name: string;
    slug: string;
    logo: string;
    email: string;
    phone: string;
    website: string;
  };
  settings: { maxVisiblePerSize: number; shippingFreeFrom: number; shippingCosts: number };
  customer: {
    id: string;
    pricingId: string;
    customerNumber: string;
    companyName: string;
    contactPerson: string;
    email: string;
    phone: string;
    street: string;
    houseNumber: string;
    houseNumberAddition: string;
    postalCode: string;
    city: string;
    country: string;
    deliveryAddress: null | {
      street: string;
      houseNumber: string;
      houseNumberAddition: string;
      postalCode: string;
      city: string;
      country: string;
    };
    chamberOfCommerceNumber: string;
    vatNumber: string;
    paymentDays: number;
    priceListId: string;
    discountPercentage: number;
  };
};

export type PortalContext = {
  supabase: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  email: string;
  memberships: PortalMembership[];
  active: PortalMembership | null;
  language: PortalLanguage;
  t: Translate;
};

/** Wie is er ingelogd in de klantomgeving, bij welk bedrijf en in welke taal. */
export async function getPortalContext(): Promise<PortalContext> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/portal/inloggen");

  const { data, error } = await supabase.rpc("portal_memberships");
  if (error) throw new Error(error.message);

  const memberships: PortalMembership[] = ((data ?? []) as Record<string, unknown>[]).map(
    (row) => ({
      organizationId: String(row.organization_id),
      organizationName: String(row.organization_name ?? ""),
      slug: String(row.slug ?? ""),
      displayName: String(row.display_name ?? row.organization_name ?? ""),
      customerId: String(row.customer_id),
      customerName: String(row.customer_name ?? ""),
      language: normalizeLanguage(row.language),
    }),
  );

  const cookieStore = await cookies();
  const preferredOrg = cookieStore.get(PORTAL_ORG_COOKIE)?.value ?? "";
  const active =
    memberships.find((item) => item.organizationId === preferredOrg) ?? memberships[0] ?? null;

  const cookieLanguage = cookieStore.get(PORTAL_LANG_COOKIE)?.value;
  const language = cookieLanguage
    ? normalizeLanguage(cookieLanguage)
    : (active?.language ?? "nl");

  return {
    supabase,
    userId: user.id,
    email: user.email ?? "",
    memberships,
    active,
    language,
    t: translator(language),
  };
}

/** Zoals getPortalContext, maar alleen als er een klant bij het bedrijf hoort. */
export async function requirePortalCustomer() {
  const context = await getPortalContext();
  if (!context.active) redirect("/portal");
  return context as PortalContext & { active: PortalMembership };
}

async function rpc<T>(context: PortalContext, name: string, organizationId: string) {
  const { data, error } = await context.supabase.rpc(name, {
    p_organization_id: organizationId,
  });
  if (error) throw new Error(error.message);
  return data as T;
}

export async function loadPortalProfile(context: PortalContext & { active: PortalMembership }) {
  const profile = await rpc<PortalProfile | null>(
    context,
    "portal_profile",
    context.active.organizationId,
  );
  if (!profile) redirect("/portal");
  return profile;
}

// ----- Collectie --------------------------------------------------------------

type CatalogVariantRow = {
  id: string;
  sku: string;
  color: string;
  colorCode?: string;
  size: string;
  basePrice: number | null;
  available: number;
  soldOut: boolean;
  /** Vanaf migratie 202701020006; ontbreekt het, dan tellen alle varianten. */
  purchased?: boolean;
  /** Vanaf migratie 202701020011: nu al vrij op voorraad (afgetopt zoals available). */
  inStock?: number;
  /** Er is ook besteld-maar-nog-niet-binnen beschikbaar. */
  preOrder?: boolean;
  /** Verwachte binnenkomst van de pre-order (jjjj-mm-dd). */
  expectedDate?: string | null;
};

type CatalogRow = {
  id: string;
  code: string;
  name: string;
  nameEn: string;
  description: string;
  descriptionEn: string;
  brand: string;
  collection: string;
  category: string;
  material: string;
  fit: string;
  colors: string[];
  sizes: string[];
  basePrice: number;
  recommendedRetailPrice: number;
  image: { bucket: string; path: string } | null;
  variants: CatalogVariantRow[];
};

export type PortalVariant = {
  id: string;
  color: string;
  colorCode: string;
  size: string;
  /** Prijs per stuk vóór klantkorting (zoals op de orderregel). */
  unitPrice: number;
  /** Prijs per stuk na klantkorting (wat de klant betaalt). */
  price: number;
  available: number;
  soldOut: boolean;
  /** Stuks die nu al op voorraad liggen. */
  inStock: number;
  /** Nog niet binnen, wel te bestellen (pre-order). */
  preOrder: boolean;
  expectedDate: string | null;
};

export type PortalArticle = {
  id: string;
  code: string;
  name: string;
  description: string;
  brand: string;
  collection: string;
  category: string;
  material: string;
  fit: string;
  colors: string[];
  sizes: string[];
  price: number;
  recommendedRetailPrice: number;
  imageUrl: string;
  variants: PortalVariant[];
  soldOut: boolean;
  partlySoldOut: boolean;
};

function orderedSizes(row: CatalogRow) {
  const present = [...new Set(row.variants.map((variant) => variant.size).filter(Boolean))];
  const preferred = (Array.isArray(row.sizes) ? row.sizes.map(String) : []).filter((size) =>
    present.includes(size),
  );
  return [...preferred, ...present.filter((size) => !preferred.includes(size))];
}

/**
 * De collectie voor de ingelogde klant: artikelen uit de database (al
 * afgeschermd en afgekapt), met de eigen prijs per variant. De prijs wordt
 * hier op de server berekend met dezelfde regels als in het ordervenster;
 * prijsafspraken van andere klanten verlaten de server niet.
 */
export async function loadPortalCatalog(
  context: PortalContext & { active: PortalMembership },
  profile: PortalProfile,
): Promise<PortalArticle[]> {
  const rows =
    (await rpc<CatalogRow[] | null>(context, "portal_catalog", context.active.organizationId)) ??
    [];

  const admin = getAdminClient();
  const pricing = await loadPricingData(admin, context.active.organizationId);
  const stamColorCodes = await loadStamColorCodes(admin, context.active.organizationId);
  const discount = Number(profile.customer.discountPercentage) || 0;
  const today = new Date().toISOString().slice(0, 10);

  const unitPriceFor = (productId: string, variantId: string, basePrice: number) => {
    const resolved = resolveSalesPriceWith(pricing, {
      basePrice,
      customerId: profile.customer.pricingId,
      priceListId: profile.customer.priceListId,
      productId,
      variantId,
      quantity: 1,
      orderDate: today,
    });
    return safeMoney(resolved.unitPrice);
  };
  const priceFor = (productId: string, variantId: string, basePrice: number) =>
    safeMoney(unitPriceFor(productId, variantId, basePrice) * (1 - discount / 100));

  // Foto's staan in een afgeschermde opslag: tijdelijke links van 1 uur.
  const imageUrls = new Map<string, string>();
  const byBucket = new Map<string, string[]>();
  for (const row of rows) {
    if (!row.image) continue;
    const list = byBucket.get(row.image.bucket) ?? [];
    list.push(row.image.path);
    byBucket.set(row.image.bucket, list);
  }
  for (const [bucket, paths] of byBucket) {
    const { data } = await admin.storage.from(bucket).createSignedUrls(paths, 3600);
    for (const item of data ?? []) {
      if (item.path && item.signedUrl) imageUrls.set(`${bucket}/${item.path}`, item.signedUrl);
    }
  }

  const english = context.language === "en";

  return rows.map((row) => {
    // Alleen wat ooit is ingekocht (open-to-buy): een kleur of maat zonder
    // inkoop laat de klantomgeving helemaal weg.
    // Alleen de kleuren en maten die bij het artikel zijn aangevinkt (zoals in
    // het ordervenster): varianten van een uitgezette kleur of maat blijven
    // soms in STiTch staan, maar horen er niet bij.
    const variants = row.variants
      .filter((variant) => variant.purchased !== false)
      .filter((variant) => isActiveVariant({ colors: row.colors, sizes: row.sizes }, variant))
      .map((variant) => ({
      id: variant.id,
      color: variant.color,
      colorCode: realColorCode(variant.colorCode) || stamColorCodes.get(variant.color.trim().toLowerCase()) || "",
      size: variant.size,
      unitPrice: unitPriceFor(row.id, variant.id, Number(variant.basePrice ?? row.basePrice) || 0),
      price: priceFor(row.id, variant.id, Number(variant.basePrice ?? row.basePrice) || 0),
      available: Math.max(0, Number(variant.available) || 0),
      soldOut: Boolean(variant.soldOut),
      // Zonder migratie 0011: alles wat beschikbaar is telt als voorraad.
      inStock: Math.max(0, Number(variant.inStock ?? variant.available) || 0),
      preOrder: variant.preOrder === true,
      expectedDate: variant.preOrder === true ? variant.expectedDate ?? null : null,
    }));
    const prices = variants.map((variant) => variant.price);
    const soldOutCount = variants.filter((variant) => variant.soldOut).length;

    return {
      id: row.id,
      code: row.code,
      name: (english && row.nameEn) || row.name,
      description: (english && row.descriptionEn) || row.description,
      brand: row.brand,
      collection: row.collection,
      category: row.category,
      material: row.material,
      fit: row.fit,
      colors: [...new Set(variants.map((variant) => variant.color).filter(Boolean))],
      sizes: orderedSizes(row),
      price: prices.length ? Math.min(...prices) : priceFor(row.id, "", Number(row.basePrice) || 0),
      recommendedRetailPrice: Number(row.recommendedRetailPrice) || 0,
      imageUrl: row.image ? (imageUrls.get(`${row.image.bucket}/${row.image.path}`) ?? "") : "",
      variants,
      soldOut: variants.length > 0 && soldOutCount === variants.length,
      partlySoldOut: soldOutCount > 0 && soldOutCount < variants.length,
    };
  });
}

/**
 * Een echt kleurnummer, geen automatische noodcode (zoals ARMY_LIGHT_GREEN,
 * die STiTch zelf maakt van de naam als een kleur geen nummer heeft).
 */
function realColorCode(value: unknown) {
  const code = String(value ?? "").trim();
  if (!code) return "";
  if (/^[A-Z0-9]+(?:_[A-Z0-9]+)+$/.test(code) && /[A-Z]{3,}/.test(code)) return "";
  return code;
}

/** Kleurnummers uit de stamgegevens (Instellingen → Stamgegevens → Kleuren). */
async function loadStamColorCodes(
  admin: ReturnType<typeof getAdminClient>,
  organizationId: string,
) {
  const codes = new Map<string, string>();
  const { data } = await admin
    .from("shared_application_state")
    .select("storage_value")
    .eq("organization_id", organizationId)
    .eq("storage_key", "stitch-master-data-v1")
    .maybeSingle();
  try {
    const store = JSON.parse(String(data?.storage_value ?? "{}")) as {
      colorFamilies?: { name?: string; code?: string }[];
    };
    for (const color of store.colorFamilies ?? []) {
      const name = String(color.name ?? "").trim().toLowerCase();
      const code = realColorCode(color.code);
      if (name && code) codes.set(name, code);
    }
  } catch {
    // Onleesbare stamgegevens: dan alleen de nummers van de varianten.
  }
  return codes;
}

/** Heeft deze gebruiker toestemming gegeven voor mails over collecties en acties? */
export async function loadMarketingOptIn(context: PortalContext & { active: PortalMembership }) {
  const { data, error } = await getAdminClient()
    .from("customer_portal_users")
    .select("marketing_opt_in")
    .eq("organization_id", context.active.organizationId)
    .eq("user_id", context.userId)
    .maybeSingle();
  // Kolom bestaat nog niet (migratie 0009 niet gedraaid): niet ingeschreven.
  if (error) return false;
  return Boolean(data?.marketing_opt_in);
}

/** Toestemming voor mails vastleggen of intrekken. */
export async function saveMarketingOptIn(context: PortalContext & { active: PortalMembership }, optIn: boolean) {
  const { error } = await getAdminClient()
    .from("customer_portal_users")
    .update({ marketing_opt_in: optIn, marketing_opt_in_at: new Date().toISOString() })
    .eq("organization_id", context.active.organizationId)
    .eq("user_id", context.userId);
  return !error;
}

// ----- Geschiedenis ---------------------------------------------------------------

export type PortalOrder = {
  id: string;
  orderNumber: string;
  orderDate: string;
  requestedDeliveryDate: string | null;
  status: string;
  subtotal: number;
  vat: number;
  total: number;
  lines: {
    productCode: string;
    productName: string;
    color: string;
    size: string;
    quantity: number;
    deliveredQuantity: number;
    /** Aanwezig zodra migratie 202701020003 is uitgevoerd. */
    reservedQuantity?: number;
    waitingQuantity?: number;
    expectedDate?: string | null;
    unitPrice: number;
    discountPercentage: number;
    lineTotal: number;
  }[];
  deliveries: { id: string; deliveryNumber: string; deliveryDate: string; quantity: number }[];
};

export type PortalInvoice = {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string | null;
  status: string;
  subtotal: number;
  vat: number;
  total: number;
  outstandingAmount: number;
  orderNumber: string | null;
};

export async function loadPortalOrders(context: PortalContext & { active: PortalMembership }) {
  return (
    (await rpc<PortalOrder[] | null>(context, "portal_orders", context.active.organizationId)) ?? []
  );
}

export async function loadPortalInvoices(context: PortalContext & { active: PortalMembership }) {
  return (
    (await rpc<PortalInvoice[] | null>(
      context,
      "portal_invoices",
      context.active.organizationId,
    )) ?? []
  );
}

// ----- Foto's van één artikel --------------------------------------------------

export type PortalImage = {
  url: string;
  color: string;
  role: string;
  /** FRONT of BACK (vanaf migratie 202701020007; anders altijd FRONT). */
  side: "FRONT" | "BACK";
  /** Gemaakt in de AI Studio. */
  ai: boolean;
};

/**
 * Alle goedgekeurde foto's van een artikel, met kleur en soort, in de
 * volgorde van een productpagina. Leeg zolang migratie 202701020004 niet is
 * uitgevoerd.
 */
export async function loadPortalArticleImages(
  context: PortalContext & { active: PortalMembership },
  productId: string,
): Promise<PortalImage[]> {
  const { data, error } = await context.supabase.rpc("portal_article_images", {
    p_organization_id: context.active.organizationId,
    p_product_id: productId,
  });
  if (error || !Array.isArray(data)) return [];

  const rows = data as {
    bucket: string;
    path: string;
    color: string;
    role: string;
    side?: string;
    ai?: boolean;
  }[];
  const admin = getAdminClient();
  const byBucket = new Map<string, string[]>();
  for (const row of rows) {
    const list = byBucket.get(row.bucket) ?? [];
    list.push(row.path);
    byBucket.set(row.bucket, list);
  }
  const urls = new Map<string, string>();
  for (const [bucket, paths] of byBucket) {
    const { data: signed } = await admin.storage.from(bucket).createSignedUrls([...new Set(paths)], 3600);
    for (const item of signed ?? []) {
      if (item.path && item.signedUrl) urls.set(`${bucket}/${item.path}`, item.signedUrl);
    }
  }

  return rows
    .map((row) => ({
      url: urls.get(`${row.bucket}/${row.path}`) ?? "",
      color: row.color ?? "",
      role: row.role ?? "",
      side: (row.side === "BACK" ? "BACK" : "FRONT") as "FRONT" | "BACK",
      ai: row.ai === true,
    }))
    .filter((image) => image.url);
}

// ----- Hoofdfoto per artikel en kleur ----------------------------------------------

export function colorKey(productId: string, color: string) {
  return `${productId}|${color.trim().toLowerCase()}`;
}

/**
 * Per artikel en kleur de beste foto (tijdelijke link van 1 uur). Leeg zolang
 * migratie 202701020005 niet is uitgevoerd; dan valt de collectie terug op de
 * hoofdfoto van het artikel.
 */
export async function loadPortalColorImages(
  context: PortalContext & { active: PortalMembership },
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const { data, error } = await context.supabase.rpc("portal_color_images", {
    p_organization_id: context.active.organizationId,
  });
  if (error || !Array.isArray(data)) return result;

  const rows = data as { productId: string; color: string; bucket: string; path: string }[];
  const admin = getAdminClient();
  const byBucket = new Map<string, string[]>();
  for (const row of rows) {
    const list = byBucket.get(row.bucket) ?? [];
    list.push(row.path);
    byBucket.set(row.bucket, list);
  }
  const urls = new Map<string, string>();
  for (const [bucket, paths] of byBucket) {
    const { data: signed } = await admin.storage.from(bucket).createSignedUrls([...new Set(paths)], 3600);
    for (const item of signed ?? []) {
      if (item.path && item.signedUrl) urls.set(`${bucket}/${item.path}`, item.signedUrl);
    }
  }
  for (const row of rows) {
    const url = urls.get(`${row.bucket}/${row.path}`);
    if (url) result.set(colorKey(row.productId, row.color), url);
  }
  return result;
}
