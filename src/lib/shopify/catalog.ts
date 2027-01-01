import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { isActiveVariant } from "@/lib/variant-activity";

/**
 * Leest uit Stitch wat er naar Shopify moet: actieve artikelen met hun
 * varianten, de CAP (adviesprijs incl. btw) als prijs, goedgekeurde foto's en
 * de voorraad die de webshop mag verkopen.
 *
 * Webshopvoorraad per variant = vrije voorraad in het magazijn (aanwezig min
 * gereserveerd), min het deel van open verkooporders (geen concept of
 * geannuleerd, nog niet geleverd of gereserveerd) dat niet gedekt wordt door
 * inkoop die nog binnenkomt. Zo verkoopt de webshop alleen wat er echt ligt en
 * niet al aan een winkel is beloofd; beginvoorraad zonder inkooporder telt
 * ook mee. Geen voorverkoop.
 */

export type StitchVariant = {
  id: string;
  sku: string;
  color: string;
  size: string;
  price: number;
};

export type StitchMedia = {
  assetId: string;
  bucket: string;
  path: string;
  name: string;
  /** Kleur van de foto in Stitch (leeg = geen kleur vastgelegd). */
  colorName: string;
  /** Hoofdfoto van die kleur. */
  isColorPrimary: boolean;
  /** Achterkant van het kledingstuk (pose BACK in de AI-studio). */
  isBack: boolean;
};

export type StitchProduct = {
  id: string;
  code: string;
  name: string;
  status: string;
  brand: string;
  collection: string;
  category: string;
  material: string;
  description: string;
  price: number;
  sizes: string[];
  variants: StitchVariant[];
  media: StitchMedia[];
};

const sizeOrder = ["XXXS", "XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL"];

export function sortSizes(values: string[], preferred: string[] = []) {
  const unique = [...new Set(values)];
  // Standaardmaten altijd in vaste volgorde (XS voor S), ook als het artikel
  // ze in een andere volgorde heeft; andere maten (S/M, 36) zoals in Stitch.
  return unique.sort((a, b) => {
    const ia = sizeOrder.indexOf(a.toUpperCase());
    const ib = sizeOrder.indexOf(b.toUpperCase());
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    const pa = preferred.indexOf(a);
    const pb = preferred.indexOf(b);
    if (pa !== -1 && pb !== -1) return pa - pb;
    return a.localeCompare(b, "nl", { numeric: true });
  });
}

const num = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** Haalt alle rijen op, ook boven de standaardgrens van 1000 van Supabase. */
async function selectAll<T>(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  build: (from: number, to: number) => PromiseLike<{ data: any; error: { message: string } | null }>,
): Promise<T[]> {
  const pageSize = 1000;
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await build(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as T[]));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

type ProductRow = {
  id: string;
  product_code: string;
  name: string;
  brand: string | null;
  season: string | null;
  category: string | null;
  material: string | null;
  sales_price: number | null;
  profile: Record<string, unknown> | null;
};

type VariantRow = {
  id: string;
  product_id: string;
  sku: string;
  color: string | null;
  size: string | null;
  profile: Record<string, unknown> | null;
};

export async function loadStitchProducts(
  supabase: SupabaseClient,
  organizationId: string,
): Promise<StitchProduct[]> {
  const products = await selectAll<ProductRow>((from, to) =>
    supabase
      .from("products")
      .select("id, product_code, name, brand, season, category, material, sales_price, profile")
      .eq("organization_id", organizationId)
      .order("product_code")
      .range(from, to),
  );

  const variants = await selectAll<VariantRow>((from, to) =>
    supabase
      .from("product_variants")
      .select("id, product_id, sku, color, size, profile")
      .eq("organization_id", organizationId)
      .order("sku")
      .range(from, to),
  );

  const links = await selectAll<{
    entity_id: string;
    is_primary: boolean;
    sort_order: number;
    color_name: string | null;
    is_color_primary: boolean | null;
    media_assets: {
      id: string;
      name: string;
      status: string;
      kind: string;
      storage_bucket: string;
      storage_path: string;
      archived_at: string | null;
      ai_job_id: string | null;
    } | null;
  }>((from, to) =>
    supabase
      .from("media_asset_links")
      .select(
        "entity_id, is_primary, sort_order, color_name, is_color_primary, media_assets (id, name, status, kind, storage_bucket, storage_path, archived_at, ai_job_id)",
      )
      .eq("organization_id", organizationId)
      .eq("entity_type", "PRODUCT")
      .order("is_primary", { ascending: false })
      .order("sort_order", { ascending: true })
      .range(from, to),
  );

  // Welke foto's een achterkant zijn: dat staat als pose bij de AI-opdracht
  // waaruit de foto kwam. Foto's zonder opdracht tellen als voorkant.
  const jobIds = [
    ...new Set(
      links
        .map((link) => (Array.isArray(link.media_assets) ? link.media_assets[0] : link.media_assets))
        .map((asset) => asset?.ai_job_id)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const backJobIds = new Set<string>();
  for (let start = 0; start < jobIds.length; start += 200) {
    const { data, error } = await supabase
      .from("ai_studio_jobs")
      .select("id, pose")
      .in("id", jobIds.slice(start, start + 200));
    if (error) throw new Error(error.message);
    for (const job of data ?? []) if (job.pose === "BACK") backJobIds.add(job.id);
  }

  const mediaByProduct = new Map<string, StitchMedia[]>();
  for (const link of links) {
    const asset = Array.isArray(link.media_assets) ? link.media_assets[0] : link.media_assets;
    if (!asset || asset.status !== "APPROVED" || asset.kind !== "IMAGE" || asset.archived_at) continue;
    if (!asset.storage_bucket || !asset.storage_path) continue;
    const list = mediaByProduct.get(link.entity_id) ?? [];
    if (list.some((item) => item.assetId === asset.id)) continue;
    list.push({
      assetId: asset.id,
      bucket: asset.storage_bucket,
      path: asset.storage_path,
      name: asset.name,
      colorName: str(link.color_name),
      isColorPrimary: link.is_color_primary === true,
      isBack: Boolean(asset.ai_job_id && backJobIds.has(asset.ai_job_id)),
    });
    mediaByProduct.set(link.entity_id, list);
  }

  const variantsByProduct = new Map<string, VariantRow[]>();
  for (const variant of variants) {
    const list = variantsByProduct.get(variant.product_id) ?? [];
    list.push(variant);
    variantsByProduct.set(variant.product_id, list);
  }

  return products.map((row) => {
    const profile = row.profile ?? {};
    const productPrice = num(profile.recommendedRetailPrice);
    const preferredSizes = Array.isArray(profile.sizes) ? profile.sizes.map(String) : [];
    // Varianten met profile.notProduced = true (maat/kleur die niet gemaakt
    // wordt) of met een kleur of maat die bij het artikel niet meer is
    // aangevinkt, gaan niet naar de webshop; staan ze al in Shopify, dan
    // haalt de sync ze daar weg.
    const activeLists = {
      colors: Array.isArray(profile.colors) ? profile.colors.map(String) : [],
      sizes: preferredSizes,
    };
    const productVariants = (variantsByProduct.get(row.id) ?? [])
      .filter((variant) => variant.profile?.notProduced !== true)
      .filter((variant) =>
        isActiveVariant(activeLists, { color: str(variant.color), size: str(variant.size) }),
      )
      .map((variant) => {
      const variantProfile = variant.profile ?? {};
      const variantPrice = num(variantProfile.recommendedRetailPrice);
      return {
        id: variant.id,
        sku: variant.sku.trim(),
        color: str(variant.color) || str(variantProfile.color),
        size: str(variant.size) || str(variantProfile.size),
        price: variantPrice > 0 ? variantPrice : productPrice,
      };
    });

    const sizes = sortSizes(
      productVariants.map((variant) => variant.size).filter(Boolean),
      preferredSizes,
    );
    const colors = [...new Set(productVariants.map((variant) => variant.color))];
    // Varianten in de volgorde kleur, dan maat, zoals ze in Shopify staan.
    productVariants.sort(
      (a, b) =>
        colors.indexOf(a.color) - colors.indexOf(b.color) ||
        sizes.indexOf(a.size) - sizes.indexOf(b.size),
    );

    return {
      id: row.id,
      code: row.product_code,
      name: row.name,
      status: str(profile.status) || "Actief",
      brand: str(profile.brand) || str(row.brand),
      collection: str(profile.collection) || str(row.season),
      category: str(profile.category) || str(row.category),
      material: str(profile.material) || str(row.material),
      description: str(profile.description),
      price: productPrice,
      sizes,
      variants: productVariants,
      media: mediaByProduct.get(row.id) ?? [],
    };
  });
}

export type WebshopStock = {
  variantId: string;
  purchased: number;
  sold: number;
  otbFree: number;
  onHand: number;
  reserved: number;
  physicalFree: number;
  /** Besteld bij de fabrikant en nog niet ontvangen. */
  incoming: number;
  /** Open verkooporders: nog niet geleverd en nog niet gereserveerd. */
  openDemand: number;
  webshop: number;
};

const excludedSalesStatuses = new Set(["Concept", "Geannuleerd"]);

export async function loadWebshopStock(
  supabase: SupabaseClient,
  organizationId: string,
  variantIds: string[],
): Promise<Map<string, WebshopStock>> {
  const wanted = new Set(variantIds);

  const purchaseLines = await selectAll<{
    variant_id: string;
    ordered_quantity: number;
    received_quantity: number | null;
    purchase_orders: { status: string } | null;
  }>((from, to) =>
    supabase
      .from("purchase_order_lines")
      .select("variant_id, ordered_quantity, received_quantity, purchase_orders!inner (status)")
      .eq("organization_id", organizationId)
      .range(from, to),
  );

  const salesLines = await selectAll<{
    variant_id: string;
    quantity: number;
    delivered_quantity: number | null;
    reserved_quantity: number | null;
    sales_orders: { status: string } | null;
  }>((from, to) =>
    supabase
      .from("sales_order_lines")
      .select("variant_id, quantity, delivered_quantity, reserved_quantity, sales_orders!inner (status)")
      .eq("organization_id", organizationId)
      .range(from, to),
  );

  const { data: location, error: locationError } = await supabase
    .from("stock_locations")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("code", "MAIN")
    .maybeSingle();
  if (locationError) throw new Error(locationError.message);

  const balances = location
    ? await selectAll<{ variant_id: string; quantity: number; reserved_quantity: number }>(
        (from, to) =>
          supabase
            .from("stock_balances")
            .select("variant_id, quantity, reserved_quantity")
            .eq("organization_id", organizationId)
            .eq("location_id", location.id)
            .range(from, to),
      )
    : [];

  const result = new Map<string, WebshopStock>();
  const entry = (variantId: string) => {
    let item = result.get(variantId);
    if (!item) {
      item = {
        variantId,
        purchased: 0,
        sold: 0,
        otbFree: 0,
        onHand: 0,
        reserved: 0,
        physicalFree: 0,
        incoming: 0,
        openDemand: 0,
        webshop: 0,
      };
      result.set(variantId, item);
    }
    return item;
  };

  for (const id of wanted) entry(id);

  for (const line of purchaseLines) {
    const order = Array.isArray(line.purchase_orders) ? line.purchase_orders[0] : line.purchase_orders;
    if (!wanted.has(line.variant_id) || order?.status === "Geannuleerd") continue;
    const item = entry(line.variant_id);
    item.purchased += num(line.ordered_quantity);
    item.incoming += Math.max(0, num(line.ordered_quantity) - num(line.received_quantity));
  }

  for (const line of salesLines) {
    const order = Array.isArray(line.sales_orders) ? line.sales_orders[0] : line.sales_orders;
    if (!wanted.has(line.variant_id) || !order || excludedSalesStatuses.has(order.status)) continue;
    const item = entry(line.variant_id);
    item.sold += num(line.quantity);
    item.openDemand += Math.max(
      0,
      num(line.quantity) - num(line.delivered_quantity) - num(line.reserved_quantity),
    );
  }

  for (const balance of balances) {
    if (!wanted.has(balance.variant_id)) continue;
    const item = entry(balance.variant_id);
    item.onHand += num(balance.quantity);
    item.reserved += num(balance.reserved_quantity);
  }

  for (const item of result.values()) {
    item.otbFree = Math.max(0, item.purchased - item.sold);
    item.physicalFree = Math.max(0, item.onHand - item.reserved);
    // Alleen wat echt in het magazijn ligt is te koop. Open orders worden
    // eerst gedekt door wat nog binnenkomt; wat daar niet in past, gaat van
    // de voorraad af.
    const claimOnStock = Math.max(0, item.openDemand - item.incoming);
    item.webshop = Math.floor(Math.max(0, item.physicalFree - claimOnStock));
  }

  return result;
}

/** Kleurnamen vergelijken zonder hoofdletters, spaties en leestekens. */
export function sameColor(first: string, second: string) {
  const normalize = (value: string) =>
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  const a = normalize(first);
  return a !== "" && a === normalize(second);
}

/**
 * De foto die bij een kleur hoort. Een voorkant gaat altijd voor een
 * achterkant, ook als de achterkant hoofdfoto van die kleur is; daarbinnen
 * de hoofdfoto van die kleur, anders de eerste. Alleen achterkanten: de
 * achterkant. Geen foto met die kleur = geen variantfoto.
 */
export function photoForColor(media: StitchMedia[], color: string) {
  const ofColor = media.filter((item) => sameColor(item.colorName, color));
  const fronts = ofColor.filter((item) => !item.isBack);
  const pool = fronts.length ? fronts : ofColor;
  return pool.find((item) => item.isColorPrimary) ?? pool[0] ?? null;
}
