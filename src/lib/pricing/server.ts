import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  defaultPriceLists,
  safeMoney,
  type PriceAgreement,
  type PriceList,
  type PricingData,
  type PricingPromotion,
  type ScheduledArticlePrice,
} from "@/lib/pricing/resolve";

type Row = Record<string, unknown>;

export const pricingCollections = [
  "price-lists",
  "price-agreements",
  "scheduled-prices",
  "promotions",
] as const;

export type PricingCollection = (typeof pricingCollections)[number];

export function isPricingCollection(value: string): value is PricingCollection {
  return (pricingCollections as readonly string[]).includes(value);
}

const text = (value: unknown) => (value == null ? "" : String(value));
const num = (value: unknown, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};
const bool = (value: unknown) => value !== false;
/** "" in de app is "geen datum" in de database. */
const dateOrNull = (value: unknown) => {
  const result = text(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(result) ? result : null;
};
const isoOrNow = (value: unknown) => {
  const result = text(value);
  return result && !Number.isNaN(Date.parse(result)) ? result : new Date().toISOString();
};

type CollectionConfig<T> = {
  table: string;
  /**
   * Volgorde zoals de app de lijst altijd bijhield: nieuwe prijslijsten en
   * afspraken achteraan, nieuwe toekomstprijzen en promoties vooraan. Bij
   * gelijke voorwaarden bepaalt die volgorde welke regel wint.
   */
  newestFirst: boolean;
  /** Waar deze gegevens vóór de migratie stonden (shared_application_state). */
  legacyKey: string;
  fromRow: (row: Row) => T;
  toRow: (organizationId: string, item: Row) => Row;
};

const priceLists: CollectionConfig<PriceList> = {
  table: "price_lists",
  legacyKey: "fashion-erp-price-lists-v1",
  newestFirst: false,
  fromRow: (row) => ({
    id: text(row.id),
    code: text(row.code),
    name: text(row.name),
    adjustmentPercentage: num(row.adjustment_percentage),
    isActive: bool(row.is_active),
    createdAt: text(row.created_at),
    updatedAt: text(row.updated_at),
  }),
  toRow: (organizationId, item) => ({
    organization_id: organizationId,
    id: text(item.id),
    code: text(item.code).trim().toUpperCase(),
    name: text(item.name).trim(),
    adjustment_percentage: num(item.adjustmentPercentage),
    is_active: bool(item.isActive),
    created_at: isoOrNow(item.createdAt),
    updated_at: new Date().toISOString(),
  }),
};

const priceAgreements: CollectionConfig<PriceAgreement> = {
  table: "price_agreements",
  legacyKey: "fashion-erp-price-agreements-v1",
  newestFirst: false,
  fromRow: (row) => ({
    id: text(row.id),
    priceListId: text(row.price_list_id),
    customerId: text(row.customer_id),
    productId: text(row.product_id),
    variantId: text(row.variant_id),
    minQuantity: Math.max(1, num(row.min_quantity, 1)),
    unitPrice: safeMoney(num(row.unit_price)),
    validFrom: text(row.valid_from),
    validUntil: text(row.valid_until),
    createdAt: text(row.created_at),
    updatedAt: text(row.updated_at),
  }),
  toRow: (organizationId, item) => ({
    organization_id: organizationId,
    id: text(item.id),
    price_list_id: text(item.priceListId),
    customer_id: text(item.customerId),
    product_id: text(item.productId),
    variant_id: text(item.variantId),
    min_quantity: Math.max(1, Math.floor(num(item.minQuantity, 1))),
    unit_price: safeMoney(num(item.unitPrice)),
    valid_from: dateOrNull(item.validFrom),
    valid_until: dateOrNull(item.validUntil),
    created_at: isoOrNow(item.createdAt),
    updated_at: new Date().toISOString(),
  }),
};

const scheduledPrices: CollectionConfig<ScheduledArticlePrice> = {
  table: "scheduled_article_prices",
  legacyKey: "fashion-erp-scheduled-article-prices-v1",
  newestFirst: true,
  fromRow: (row) => ({
    id: text(row.id),
    productId: text(row.product_id),
    variantId: text(row.variant_id),
    salesPrice: safeMoney(num(row.sales_price)),
    recommendedRetailPrice: safeMoney(num(row.recommended_retail_price)),
    validFrom: text(row.valid_from),
    validUntil: text(row.valid_until),
    note: text(row.note),
    isActive: bool(row.is_active),
    createdBy: text(row.created_by) || "Daan",
    createdAt: text(row.created_at),
    updatedAt: text(row.updated_at),
  }),
  toRow: (organizationId, item) => ({
    organization_id: organizationId,
    id: text(item.id),
    product_id: text(item.productId),
    variant_id: text(item.variantId),
    sales_price: safeMoney(num(item.salesPrice)),
    recommended_retail_price: safeMoney(num(item.recommendedRetailPrice)),
    valid_from: dateOrNull(item.validFrom),
    valid_until: dateOrNull(item.validUntil),
    note: text(item.note),
    is_active: bool(item.isActive),
    created_by: text(item.createdBy),
    created_at: isoOrNow(item.createdAt),
    updated_at: new Date().toISOString(),
  }),
};

const promotions: CollectionConfig<PricingPromotion> = {
  table: "pricing_promotions",
  legacyKey: "fashion-erp-pricing-promotions-v1",
  newestFirst: true,
  fromRow: (row) => ({
    id: text(row.id),
    name: text(row.name),
    productId: text(row.product_id),
    variantId: text(row.variant_id),
    customerId: text(row.customer_id),
    priceListId: text(row.price_list_id),
    discountPercentage: num(row.discount_percentage),
    fixedPrice: num(row.fixed_price),
    validFrom: text(row.valid_from),
    validUntil: text(row.valid_until),
    priority: num(row.priority),
    isActive: bool(row.is_active),
    createdAt: text(row.created_at),
    updatedAt: text(row.updated_at),
  }),
  toRow: (organizationId, item) => ({
    organization_id: organizationId,
    id: text(item.id),
    name: text(item.name),
    product_id: text(item.productId),
    variant_id: text(item.variantId),
    customer_id: text(item.customerId),
    price_list_id: text(item.priceListId),
    discount_percentage: num(item.discountPercentage),
    fixed_price: safeMoney(num(item.fixedPrice)),
    valid_from: dateOrNull(item.validFrom),
    valid_until: dateOrNull(item.validUntil),
    priority: Math.floor(num(item.priority)),
    is_active: bool(item.isActive),
    created_at: isoOrNow(item.createdAt),
    updated_at: new Date().toISOString(),
  }),
};

export const pricingConfig: Record<PricingCollection, CollectionConfig<unknown>> = {
  "price-lists": priceLists as CollectionConfig<unknown>,
  "price-agreements": priceAgreements as CollectionConfig<unknown>,
  "scheduled-prices": scheduledPrices as CollectionConfig<unknown>,
  promotions: promotions as CollectionConfig<unknown>,
};

async function loadTable<T>(
  supabase: SupabaseClient,
  organizationId: string,
  config: CollectionConfig<T>,
) {
  const { data, error } = await supabase
    .from(config.table)
    .select("*")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: !config.newestFirst });

  if (error) {
    if (isMissingTable(error)) return loadLegacy(supabase, organizationId, config);
    throw new Error(error.message);
  }
  return ((data ?? []) as Row[]).map(config.fromRow);
}

/** De tabel bestaat nog niet: de migratie is nog niet uitgevoerd. */
export function isMissingTable(error: { code?: string; message?: string }) {
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    /could not find the table|does not exist/i.test(error.message ?? "")
  );
}

/**
 * Overgang: zolang de migratie niet is uitgevoerd, leest Stitch de prijzen
 * nog (alleen lezen) van de oude plek. Zo werkt deze versie ook tegen een
 * database zonder de nieuwe tabellen. Opslaan kan pas na de migratie.
 */
async function loadLegacy<T>(
  supabase: SupabaseClient,
  organizationId: string,
  config: CollectionConfig<T>,
): Promise<T[]> {
  const { data, error } = await supabase
    .from("shared_application_state")
    .select("storage_value")
    .eq("organization_id", organizationId)
    .eq("storage_key", config.legacyKey)
    .maybeSingle();

  if (error) throw new Error(error.message);

  const fallback = (config.table === "price_lists" ? defaultPriceLists : []) as T[];
  if (!data) return fallback;

  try {
    const parsed = JSON.parse(String(data.storage_value)) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

/** Alle prijsgegevens van een organisatie, zoals de app ze gebruikt. */
export async function loadPricingData(
  supabase: SupabaseClient,
  organizationId: string,
): Promise<PricingData> {
  const [lists, agreements, scheduled, promotionItems] = await Promise.all([
    loadTable(supabase, organizationId, priceLists),
    loadTable(supabase, organizationId, priceAgreements),
    loadTable(supabase, organizationId, scheduledPrices),
    loadTable(supabase, organizationId, promotions),
  ]);

  return {
    priceLists: lists,
    agreements,
    scheduledPrices: scheduled,
    promotions: promotionItems,
  };
}
