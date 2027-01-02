import "server-only";

import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  getShopifyConfig,
  missingShopifyConfig,
  resolveLocation,
  shopifyGraphQL,
  ShopifyError,
  type ShopifyConfig,
  type ShopifyLocation,
} from "@/lib/shopify/client";
import {
  loadStitchProducts,
  loadWebshopStock,
  photoForColor,
  type StitchProduct,
  type WebshopStock,
} from "@/lib/shopify/catalog";

/**
 * Fase 1 van de Shopify-koppeling: artikelen en voorraad van Stitch naar
 * Shopify. Stitch is de bron.
 *
 * - Alleen artikelen met status Actief, met varianten en met een CAP.
 * - Met SHOPIFY_ONLY_PURCHASED_VARIANTS=true gaan van een deels ingekocht
 *   artikel alleen de ingekochte varianten mee. Een actief artikel waar nog
 *   niets van is ingekocht gaat met al zijn varianten mee, op uitverkocht.
 * - Heeft de sync zelf een artikel op concept gezet en mag het weer, dan zet
 *   de sync het terug op actief. Met de hand op concept gezette artikelen
 *   blijven op concept. Het logboek (shopify_sync_runs) is het geheugen.
 * - Collectie en seizoen (SS27, HS27) gaan niet naar Shopify: niet in tags,
 *   webadres of bestandsnamen van foto's. Alleen de SKU bevat ze nog.
 * - Een nieuw product komt meteen online: actief, in de handmatige collectie
 *   "Collectie" en in het kanaal Webshop (dat laatste vraagt het recht
 *   write_publications in de Shopify-app). Titel, omschrijving,
 *   handle, merk en type worden alleen bij het aanmaken gezet, zodat
 *   aanpassingen in Shopify blijven staan. Varianten, opties (Kleur, Maat),
 *   SKU's, prijzen en foto's worden bij elke run bijgewerkt.
 * - Idempotent op SKU: eerst via de koppeltabel, anders zoekt de sync in
 *   Shopify naar een product met dezelfde SKU's voordat hij iets aanmaakt.
 * - Een proefrun (dryRun) leest Shopify wel, maar schrijft niets naar Shopify
 *   en niets naar de koppeltabellen. Elke run komt in shopify_sync_runs.
 */

export type SyncKind = "products" | "inventory";

export type SyncLogEntry = {
  level: "info" | "warn" | "error";
  message: string;
  productCode?: string;
  sku?: string;
};

export type ProductPlanItem = {
  productId: string;
  code: string;
  name: string;
  action: "create" | "update" | "draft" | "skip";
  reason?: string;
  /** Status in Shopify voor deze run (bij draft en update). */
  previousStatus?: string;
  /** Concept door de sync, nu weer verkoopbaar: terug naar actief. */
  reactivate?: boolean;
  shopifyProductId?: string;
  variants: number;
  variantsRemoved: number;
  newImages: number;
  priceRange: string;
  result?: "ok" | "error";
  error?: string;
};

export type InventoryPlanItem = {
  sku: string;
  productCode: string;
  current: number | null;
  target: number;
  purchased: number;
  sold: number;
  onHand: number;
  reserved: number;
  result?: "ok" | "error";
};

export type SyncResult = {
  runId: string | null;
  kind: SyncKind;
  dryRun: boolean;
  status: "success" | "partial" | "failed";
  location: ShopifyLocation | null;
  summary: Record<string, number>;
  products?: ProductPlanItem[];
  inventory?: InventoryPlanItem[];
  log: SyncLogEntry[];
};

type ProductLinkRow = {
  product_id: string;
  shopify_product_id: string;
  shopify_handle: string | null;
  media_map: Record<string, string> | null;
};

type VariantLinkRow = {
  variant_id: string;
  shopify_product_id: string;
  shopify_variant_id: string;
  shopify_inventory_item_id: string;
  last_quantity: number | null;
};

type ShopifyProductState = {
  id: string;
  handle: string;
  status: string;
  media: { nodes: ShopifyMediaNode[] };
  variants: {
    nodes: Array<{
      id: string;
      sku: string | null;
      inventoryItem: { id: string };
      media: { nodes: Array<{ id: string }> };
    }>;
  };
};

type ShopifyMediaNode = { id: string; originalSource?: { fileSize: number | null } | null };

const PRODUCT_STATE_FIELDS = `
  id
  handle
  status
  media(first: 100) { nodes { id ... on MediaImage { originalSource { fileSize } } } }
  variants(first: 250) { nodes { id sku inventoryItem { id } media(first: 1) { nodes { id } } } }
`;

function chunk<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function slugify(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function money(value: number) {
  return value.toFixed(2);
}

function priceRange(product: StitchProduct) {
  const prices = product.variants.map((variant) => variant.price).filter((price) => price > 0);
  if (prices.length === 0) return "";
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  return min === max ? money(min) : `${money(min)} – ${money(max)}`;
}

/** Waarom een artikel niet naar Shopify gaat, of null als het mag. */
export function ineligibleReason(product: StitchProduct): string | null {
  if (product.status !== "Actief") return `status ${product.status}`;
  if (product.variants.length === 0) return "nog niets ingekocht";
  if (product.variants.some((variant) => !variant.sku)) return "variant zonder SKU";
  if (product.variants.some((variant) => !variant.color || !variant.size)) {
    return "variant zonder kleur of maat";
  }
  if (product.variants.some((variant) => !(variant.price > 0))) return "geen CAP (adviesprijs)";
  const combos = new Set<string>();
  for (const variant of product.variants) {
    const key = `${variant.color}__${variant.size}`;
    if (combos.has(key)) return `dubbele variant ${variant.color} / ${variant.size}`;
    combos.add(key);
  }
  if (product.variants.length > 250) return "meer dan 250 varianten";
  return null;
}

function buildDescription(product: StitchProduct) {
  const parts: string[] = [];
  if (product.description) parts.push(`<p>${escapeHtml(product.description)}</p>`);
  if (product.material) parts.push(`<p>Materiaal: ${escapeHtml(product.material)}</p>`);
  return parts.join("\n");
}

function colorsOf(product: StitchProduct) {
  return [...new Set(product.variants.map((variant) => variant.color))];
}

type BuildOptions = {
  product: StitchProduct;
  activate?: boolean;
  /** Handmatige collecties waar een nieuw product in komt. */
  createCollections?: string[];
  existing: ShopifyProductState | null;
  mediaMap: Record<string, string>;
  signedUrls: Map<string, string>;
  stock: Map<string, WebshopStock>;
  location: ShopifyLocation;
};

function buildProductSetInput({
  product,
  activate,
  createCollections,
  existing,
  mediaMap,
  signedUrls,
  stock,
  location,
}: BuildOptions) {
  const existingVariantBySku = new Map(
    (existing?.variants.nodes ?? [])
      .filter((variant) => variant.sku)
      .map((variant) => [variant.sku as string, variant]),
  );

  // Foto's: bestaande Shopify-media blijven staan (ook die je in Shopify zelf
  // toevoegt), behalve foto's die uit Stitch kwamen en daar niet meer bij het
  // artikel horen. Nieuwe Stitch-foto's komen erachter (voorkanten vóór
  // achterkanten, zie hieronder).
  const stitchAssetIds = new Set(product.media.map((media) => media.assetId));
  const removedMediaIds = new Set(
    Object.entries(mediaMap)
      .filter(([assetId]) => !stitchAssetIds.has(assetId))
      .map(([, mediaId]) => mediaId),
  );
  const keptMedia = (existing?.media.nodes ?? []).filter((media) => !removedMediaIds.has(media.id));
  const keptMediaIds = new Set(keptMedia.map((media) => media.id));
  const newMedia = product.media.filter(
    (media) => !(mediaMap[media.assetId] && keptMediaIds.has(mediaMap[media.assetId])),
  );

  const newFiles = newMedia
    .filter((media) => signedUrls.has(media.assetId))
    .map((media, index) => ({
      assetId: media.assetId,
      file: {
        originalSource: signedUrls.get(media.assetId) as string,
        alt: product.name,
        contentType: "IMAGE",
        filename: `${slugify(product.name)}-${index + 1}.${
          media.path.split(".").pop()?.toLowerCase() || "png"
        }`,
      },
    }));
  // Voorkant gaat voor achterkant: nieuwe voorkanten komen vóór de eerste
  // achterkant die al in Shopify staat, nieuwe achterkanten achteraan. De
  // volgorde van wat er al staat (ook de afwisseling shoot/packshot) blijft.
  const backAssetIds = new Set(product.media.filter((media) => media.isBack).map((media) => media.assetId));
  const backMediaIds = new Set(
    Object.entries(mediaMap)
      .filter(([assetId]) => backAssetIds.has(assetId))
      .map(([, mediaId]) => mediaId),
  );
  const firstKeptBack = keptMedia.findIndex((media) => backMediaIds.has(media.id));
  const splitAt = firstKeptBack === -1 ? keptMedia.length : firstKeptBack;
  const keptFiles = keptMedia.map((media) => ({ id: media.id }));
  const files = [
    ...keptFiles.slice(0, splitAt),
    ...newFiles.filter((item) => !backAssetIds.has(item.assetId)).map((item) => item.file),
    ...keptFiles.slice(splitAt),
    ...newFiles.filter((item) => backAssetIds.has(item.assetId)).map((item) => item.file),
  ];

  // Foto per kleur: de goedgekeurde Stitch-foto met de kleur van de variant
  // (hoofdfoto van die kleur gaat voor). Een nieuwe foto wordt in dezelfde
  // productSet geupload; Shopify koppelt hem via dezelfde originalSource.
  const colorFile = (color: string): Record<string, unknown> | null => {
    const media = photoForColor(product.media, color);
    if (!media) return null;
    const mediaId = mediaMap[media.assetId];
    if (mediaId && keptMediaIds.has(mediaId)) return { id: mediaId };
    const fresh = newFiles.find((item) => item.assetId === media.assetId);
    return fresh ? fresh.file : null;
  };

  const variants = product.variants.map((variant) => {
    const current = existingVariantBySku.get(variant.sku);
    const input: Record<string, unknown> = {
      optionValues: [
        { optionName: "Kleur", name: variant.color },
        { optionName: "Maat", name: variant.size },
      ],
      sku: variant.sku,
      price: money(variant.price),
      inventoryPolicy: "DENY",
      taxable: true,
      inventoryItem: { tracked: true, requiresShipping: true },
    };
    const fileForColor = colorFile(variant.color);
    if (fileForColor) input.file = fileForColor;
    if (current) {
      input.id = current.id;
      // Geen kleurfoto in Stitch: de variantfoto die in Shopify is gekozen laten staan.
      const currentFile = current.media?.nodes[0]?.id;
      if (!fileForColor && currentFile && keptMediaIds.has(currentFile)) {
        input.file = { id: currentFile };
      }
    } else {
      input.inventoryQuantities = [
        {
          locationId: location.id,
          name: "available",
          quantity: stock.get(variant.id)?.webshop ?? 0,
        },
      ];
    }
    return input;
  });


  const sizes = product.sizes;
  const input: Record<string, unknown> = {
    productOptions: [
      { name: "Kleur", position: 1, values: colorsOf(product).map((name) => ({ name })) },
      { name: "Maat", position: 2, values: sizes.map((name) => ({ name })) },
    ],
    variants,
    files,
  };

  if (existing && activate) input.status = "ACTIVE";

  if (!existing) {
    input.title = product.name;
    // Geen artikelcode of seizoen in het webadres: consumenten mogen niet
    // kunnen zien uit welke collectie een artikel komt. Is de naam al in
    // gebruik, dan maakt Shopify het adres zelf uniek.
    input.handle = slugify(product.name);
    input.status = "ACTIVE";
    if (createCollections?.length) input.collections = createCollections;
    // Zonder merk vult Shopify zelf de naam van de winkel in.
    if (product.brand) input.vendor = product.brand;
    if (product.category) input.productType = product.category;
    const description = buildDescription(product);
    if (description) input.descriptionHtml = description;
  }

  const variantsRemoved = (existing?.variants.nodes ?? []).filter(
    (variant) => !product.variants.some((item) => item.sku === variant.sku),
  ).length;

  return {
    input,
    newMedia: newMedia.filter((media) => signedUrls.has(media.assetId)),
    keptMediaIds: [...keptMediaIds],
    variantsRemoved,
  };
}

async function findShopifyProductsBySku(config: ShopifyConfig, skus: string[]) {
  const result = new Map<string, string>();
  for (const group of chunk(skus, 40)) {
    const query = group.map((sku) => `sku:"${sku.replace(/"/g, '\\"')}"`).join(" OR ");
    const data = await shopifyGraphQL<{
      productVariants: { nodes: Array<{ sku: string | null; product: { id: string } }> };
    }>(
      config,
      `query StitchFindBySku($query: String!) {
        productVariants(first: 250, query: $query) { nodes { sku product { id } } }
      }`,
      { query },
    );
    for (const node of data.productVariants.nodes) {
      if (node.sku && group.includes(node.sku)) result.set(node.sku, node.product.id);
    }
  }
  return result;
}

/** Id's van handmatige collecties (zonder regels) met deze handles. */
async function findManualCollections(config: ShopifyConfig, handles: string[]) {
  const ids: string[] = [];
  for (const handle of handles) {
    const data = await shopifyGraphQL<{
      collectionByHandle: { id: string; ruleSet: { rules: unknown[] } | null } | null;
    }>(
      config,
      `query StitchCollection($handle: String!) {
        collectionByHandle(handle: $handle) { id ruleSet { rules { column } } }
      }`,
      { handle },
    );
    const collection = data.collectionByHandle;
    if (collection && !collection.ruleSet) ids.push(collection.id);
  }
  return ids;
}

/**
 * Het kanaal Webshop (Online Store). Zonder het recht read_publications geeft
 * Shopify een fout; dan komt een nieuw product wel actief, maar niet in de
 * Webshop, en meldt het logboek dat.
 */
async function findWebshopPublication(config: ShopifyConfig) {
  const data = await shopifyGraphQL<{
    publications: { nodes: Array<{ id: string; name: string; catalog: { title: string } | null }> };
  }>(
    config,
    `query StitchPublications {
      publications(first: 20) { nodes { id name catalog { title } } }
    }`,
  );
  const names = ["online store", "webshop", "onlinewinkel"];
  return (
    data.publications.nodes.find((item) =>
      names.some((name) => `${item.name} ${item.catalog?.title ?? ""}`.toLowerCase().includes(name)),
    )?.id ?? null
  );
}

async function publishToWebshop(config: ShopifyConfig, productId: string, publicationId: string) {
  const data = await shopifyGraphQL<{
    publishablePublish: { userErrors: Array<{ message: string }> };
  }>(
    config,
    `mutation StitchPublish($id: ID!, $input: [PublicationInput!]!) {
      publishablePublish(id: $id, input: $input) { userErrors { message } }
    }`,
    { id: productId, input: [{ publicationId }] },
  );
  const errors = data.publishablePublish.userErrors.map((error) => error.message);
  if (errors.length) throw new Error(errors.join("; "));
}

async function fetchProductStates(config: ShopifyConfig, ids: string[]) {
  const result = new Map<string, ShopifyProductState>();
  for (const group of chunk(ids, 10)) {
    const data = await shopifyGraphQL<{ nodes: Array<ShopifyProductState | null> }>(
      config,
      `query StitchProductStates($ids: [ID!]!) {
        nodes(ids: $ids) { ... on Product { ${PRODUCT_STATE_FIELDS} } }
      }`,
      { ids: group },
    );
    for (const node of data.nodes) {
      if (node?.id) result.set(node.id, node);
    }
  }
  return result;
}

/**
 * Foto's die al in Shopify staan (bijvoorbeeld met de hand toegevoegd) maar nog
 * niet in media_map, koppelen aan hun Stitch-foto. Alleen bij een exact gelijke
 * bestandsgrootte en één kandidaat aan beide kanten; anders niets aannemen.
 */
async function adoptExistingMedia(
  supabase: SupabaseClient,
  product: StitchProduct,
  existing: ShopifyProductState | null,
  storedMap: Record<string, string>,
) {
  const mediaMap = { ...storedMap };
  const adopted: Array<{ assetId: string; mediaId: string; name: string }> = [];
  if (!existing) return { mediaMap, adopted };

  const shopifyIds = new Set(existing.media.nodes.map((media) => media.id));
  const mappedIds = new Set(Object.values(mediaMap).filter((id) => shopifyIds.has(id)));
  const freeMedia = existing.media.nodes.filter(
    (media) => !mappedIds.has(media.id) && media.originalSource?.fileSize,
  );
  const unmappedAssets = product.media.filter(
    (media) => !(mediaMap[media.assetId] && shopifyIds.has(mediaMap[media.assetId])),
  );
  if (!freeMedia.length || !unmappedAssets.length) return { mediaMap, adopted };

  const sizes = new Map<string, number>();
  for (const asset of unmappedAssets) {
    const { data, error } = await supabase.storage.from(asset.bucket).info(asset.path);
    if (!error && data?.size) sizes.set(asset.assetId, data.size);
  }

  for (const asset of unmappedAssets) {
    const size = sizes.get(asset.assetId);
    if (!size) continue;
    const sameSizeAssets = unmappedAssets.filter((item) => sizes.get(item.assetId) === size);
    const candidates = freeMedia.filter(
      (media) => media.originalSource?.fileSize === size && !Object.values(mediaMap).includes(media.id),
    );
    if (sameSizeAssets.length !== 1 || candidates.length !== 1) continue;
    mediaMap[asset.assetId] = candidates[0].id;
    adopted.push({ assetId: asset.assetId, mediaId: candidates[0].id, name: asset.name });
  }
  return { mediaMap, adopted };
}

async function signMediaUrls(supabase: SupabaseClient, products: StitchProduct[]) {
  const byBucket = new Map<string, Array<{ assetId: string; path: string }>>();
  for (const product of products) {
    for (const media of product.media) {
      const list = byBucket.get(media.bucket) ?? [];
      list.push({ assetId: media.assetId, path: media.path });
      byBucket.set(media.bucket, list);
    }
  }
  const result = new Map<string, string>();
  for (const [bucket, items] of byBucket) {
    // Shopify downloadt de foto's zelf; een dag is ruim genoeg.
    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUrls(
        items.map((item) => item.path),
        60 * 60 * 24,
      );
    if (error || !data) continue;
    data.forEach((signed, index) => {
      if (signed?.signedUrl && !signed.error) result.set(items[index].assetId, signed.signedUrl);
    });
  }
  return result;
}

async function startRun(
  supabase: SupabaseClient,
  organizationId: string,
  userId: string,
  kind: SyncKind,
  dryRun: boolean,
) {
  const { data, error } = await supabase
    .from("shopify_sync_runs")
    .insert({ organization_id: organizationId, kind, dry_run: dryRun, started_by: userId })
    .select("id")
    .single();
  if (error) {
    throw new Error(
      `Logboek niet beschikbaar (${error.message}). Is de migratie 202612220002_shopify_sync.sql uitgevoerd?`,
    );
  }
  return data.id as string;
}

const DRAFTED_MARK = "[actief → concept]";
const ALREADY_DRAFT_MARK = "[stond al op concept]";

/**
 * Artikelcodes die de sync zelf van actief naar concept heeft gezet en daarna
 * niet meer heeft bijgewerkt. Per artikel telt de laatste echte run waarin het
 * iets deed; runs waarin het al op concept stond worden overgeslagen. Runs van
 * voor deze regel kennen het merkteken niet: daar telt elke geslaagde draft
 * als door de sync op concept gezet.
 */
async function loadSyncDraftedCodes(supabase: SupabaseClient, organizationId: string) {
  const { data, error } = await supabase
    .from("shopify_sync_runs")
    .select("log")
    .eq("organization_id", organizationId)
    .eq("kind", "products")
    .eq("dry_run", false)
    .in("status", ["success", "partial"])
    .order("started_at", { ascending: false })
    .limit(100);
  if (error) throw new Error(`logboek lezen: ${error.message}`);
  const decided = new Map<string, boolean>();
  for (const run of (data ?? []) as Array<{ log: SyncLogEntry[] | null }>) {
    for (const entry of run.log ?? []) {
      const code = entry.productCode;
      if (!code || decided.has(code)) continue;
      const action = entry.message.split(" ")[0].replace(/:$/, "");
      if (action === "create" || action === "update") {
        decided.set(code, false);
      } else if (action === "draft") {
        if (entry.message.includes(ALREADY_DRAFT_MARK)) continue;
        decided.set(code, entry.level !== "error");
      }
    }
  }
  return new Set([...decided].filter(([, drafted]) => drafted).map(([code]) => code));
}

async function finishRun(supabase: SupabaseClient, result: SyncResult) {
  if (!result.runId) return;
  await supabase
    .from("shopify_sync_runs")
    .update({
      status: result.status,
      summary: {
        ...result.summary,
        location: result.location?.name ?? null,
      },
      log: [
        ...result.log,
        ...(result.products ?? []).map((item) => ({
          level: item.result === "error" ? "error" : "info",
          productCode: item.code,
          message: `${item.action}${item.reason ? ` (${item.reason})` : ""}${
            item.action === "draft"
              ? item.previousStatus === "ACTIVE"
                ? ` ${DRAFTED_MARK}`
                : ` ${ALREADY_DRAFT_MARK}`
              : ""
          }${item.error ? `: ${item.error}` : ""}`,
        })),
        ...(result.inventory ?? [])
          .filter((item) => item.current !== item.target)
          .map((item) => ({
            level: item.result === "error" ? "error" : "info",
            sku: item.sku,
            message: `voorraad ${item.current ?? "–"} → ${item.target}`,
          })),
      ].slice(0, 2000),
      finished_at: new Date().toISOString(),
    })
    .eq("id", result.runId);
}

function requireConfig(): ShopifyConfig {
  const config = getShopifyConfig();
  if (!config) {
    throw new ShopifyError(
      `Shopify is nog niet ingesteld. Ontbrekend in .env: ${missingShopifyConfig().join(", ")}.`,
    );
  }
  return config;
}

/**
 * Alleen varianten die op een (niet-geannuleerde) inkooporder staan gaan naar
 * de webshop: een maat of kleur die niet wordt ingekocht krijgt nooit
 * voorraad. Een artikel waar nog niets van is ingekocht gaat met al zijn
 * varianten mee (voorraad 0).
 */
async function loadSellableProducts(supabase: SupabaseClient, organizationId: string) {
  const products = await loadStitchProducts(supabase, organizationId);
  // Nog niet actief: eerst de inkooporders in Stitch nalopen. Aanzetten met
  // SHOPIFY_ONLY_PURCHASED_VARIANTS=true.
  if (process.env.SHOPIFY_ONLY_PURCHASED_VARIANTS !== "true") {
    return products.map((product) => ({ ...product, unpurchasedVariants: 0 }));
  }
  const stock = await loadWebshopStock(
    supabase,
    organizationId,
    products.flatMap((product) => product.variants.map((variant) => variant.id)),
  );
  const isPurchased = (variant: StitchProduct["variants"][number]) =>
    (stock.get(variant.id)?.purchased ?? 0) > 0;
  return products.map((product) => {
    // Nog niets ingekocht: het artikel staat met al zijn varianten in de
    // webshop, op uitverkocht. Alleen een deels ingekocht artikel wordt gefilterd.
    if (!product.variants.some(isPurchased)) return { ...product, unpurchasedVariants: 0 };
    return {
      ...product,
      variants: product.variants.filter(isPurchased),
      sizes: product.sizes.filter((size) =>
        product.variants.some((variant) => variant.size === size && isPurchased(variant)),
      ),
      unpurchasedVariants: product.variants.filter((variant) => !isPurchased(variant)).length,
    };
  });
}

export async function runProductSync(
  supabase: SupabaseClient,
  organizationId: string,
  userId: string,
  { dryRun }: { dryRun: boolean },
): Promise<SyncResult> {
  const config = requireConfig();
  const runId = await startRun(supabase, organizationId, userId, "products", dryRun);
  const result: SyncResult = {
    runId,
    kind: "products",
    dryRun,
    status: "success",
    location: null,
    summary: {},
    products: [],
    log: [],
  };

  try {
    const location = await resolveLocation(config);
    result.location = location;

    const allProducts = await loadSellableProducts(supabase, organizationId);
    const { data: productLinks, error: linkError } = await supabase
      .from("shopify_product_links")
      .select("product_id, shopify_product_id, shopify_handle, media_map")
      .eq("organization_id", organizationId);
    if (linkError) throw new Error(linkError.message);

    const linkByProduct = new Map(
      ((productLinks ?? []) as ProductLinkRow[]).map((link) => [link.product_id, link]),
    );

    const eligible: StitchProduct[] = [];
    const plan = result.products as ProductPlanItem[];

    for (const product of allProducts) {
      const reason = ineligibleReason(product);
      const link = linkByProduct.get(product.id);
      if (!reason) {
        eligible.push(product);
        continue;
      }
      // Gekoppeld in Shopify maar niet meer te verkopen (niet actief, of niets
      // meer ingekocht): op concept zetten.
      if (link) {
        plan.push({
          productId: product.id,
          code: product.code,
          name: product.name,
          action: "draft",
          reason: product.status !== "Actief" ? `in STiTch ${product.status}` : reason,
          shopifyProductId: link.shopify_product_id,
          variants: product.variants.length,
          variantsRemoved: 0,
          newImages: 0,
          priceRange: priceRange(product),
        });
        continue;
      }
      if (product.status === "Actief") {
        plan.push({
          productId: product.id,
          code: product.code,
          name: product.name,
          action: "skip",
          reason,
          variants: product.variants.length,
          variantsRemoved: 0,
          newImages: 0,
          priceRange: priceRange(product),
        });
      }
    }

    // Bestaande Shopify-producten zoeken: eerst via de koppeling, anders op SKU.
    const unlinkedSkus = eligible
      .filter((product) => !linkByProduct.has(product.id))
      .flatMap((product) => product.variants.map((variant) => variant.sku));
    const productIdBySku = await findShopifyProductsBySku(config, unlinkedSkus);

    const shopifyIdByProduct = new Map<string, string>();
    for (const product of eligible) {
      const linked = linkByProduct.get(product.id)?.shopify_product_id;
      if (linked) {
        shopifyIdByProduct.set(product.id, linked);
        continue;
      }
      const found = new Set(
        product.variants
          .map((variant) => productIdBySku.get(variant.sku))
          .filter((id): id is string => Boolean(id)),
      );
      if (found.size > 1) {
        result.log.push({
          level: "warn",
          productCode: product.code,
          message: "SKU's staan in Shopify bij meer dan één product; het eerste wordt bijgewerkt.",
        });
      }
      const first = [...found][0];
      if (first) shopifyIdByProduct.set(product.id, first);
    }

    const draftIds = plan
      .filter((entry) => entry.action === "draft" && entry.shopifyProductId)
      .map((entry) => entry.shopifyProductId as string);
    const states = await fetchProductStates(config, [
      ...new Set([...shopifyIdByProduct.values(), ...draftIds]),
    ]);
    for (const entry of plan.filter((item) => item.action === "draft" && item.shopifyProductId)) {
      entry.previousStatus = states.get(entry.shopifyProductId as string)?.status;
    }
    const syncDrafted = await loadSyncDraftedCodes(supabase, organizationId);

    // Koppeling naar een product dat in Shopify verwijderd is: opnieuw aanmaken.
    for (const [productId, shopifyId] of shopifyIdByProduct) {
      if (!states.has(shopifyId)) {
        shopifyIdByProduct.delete(productId);
        result.log.push({
          level: "warn",
          productCode: allProducts.find((product) => product.id === productId)?.code,
          message: "Gekoppeld Shopify-product bestaat niet meer; wordt opnieuw aangemaakt.",
        });
      }
    }

    const stock = await loadWebshopStock(
      supabase,
      organizationId,
      eligible.flatMap((product) => product.variants.map((variant) => variant.id)),
    );
    const signedUrls = await signMediaUrls(supabase, eligible);

    // Nieuwe producten meteen online: collectie "Collectie" en kanaal Webshop.
    let createCollections: string[] = [];
    let webshopPublication: string | null = null;
    let webshopProblem = "";
    if (!dryRun) {
      createCollections = await findManualCollections(config, ["collectie"]);
      try {
        webshopPublication = await findWebshopPublication(config);
        if (!webshopPublication) webshopProblem = "kanaal Webshop niet gevonden";
      } catch (error) {
        webshopProblem = error instanceof Error ? error.message : String(error);
      }
    }

    for (const product of eligible) {
      const shopifyId = shopifyIdByProduct.get(product.id) ?? null;
      const existing = shopifyId ? states.get(shopifyId) ?? null : null;
      const link = linkByProduct.get(product.id);
      const adoption = await adoptExistingMedia(supabase, product, existing, link?.media_map ?? {});
      const mediaMap = adoption.mediaMap;
      for (const item of adoption.adopted) {
        result.log.push({
          level: "info",
          productCode: product.code,
          message: `Foto ${item.name} stond al in Shopify en is daaraan gekoppeld.`,
        });
      }

      const reactivate = existing?.status === "DRAFT" && syncDrafted.has(product.code);
      const built = buildProductSetInput({
        product,
        activate: reactivate,
        createCollections,
        existing,
        mediaMap,
        signedUrls,
        stock,
        location,
      });

      for (const media of product.media) {
        if (!signedUrls.has(media.assetId) && !mediaMap[media.assetId]) {
          result.log.push({
            level: "warn",
            productCode: product.code,
            message: `Foto ${media.name} staat goedgekeurd in STiTch, maar het bestand ontbreekt in de opslag.`,
          });
        }
      }

      const item: ProductPlanItem = {
        productId: product.id,
        code: product.code,
        name: product.name,
        action: existing ? "update" : "create",
        reason: reactivate ? "weer actief, de sync had het op concept gezet" : undefined,
        previousStatus: existing?.status,
        reactivate: reactivate || undefined,
        shopifyProductId: existing?.id,
        variants: product.variants.length,
        variantsRemoved: built.variantsRemoved,
        newImages: built.newMedia.length,
        priceRange: priceRange(product),
      };
      plan.push(item);

      if (dryRun) continue;

      try {
        const data = await shopifyGraphQL<{
          productSet: {
            product: (ShopifyProductState & { media: { nodes: Array<{ id: string }> } }) | null;
            userErrors: Array<{ field: string[] | null; message: string; code: string | null }>;
          };
        }>(
          config,
          `mutation StitchProductSet($input: ProductSetInput!, $identifier: ProductSetIdentifiers) {
            productSet(input: $input, identifier: $identifier, synchronous: true) {
              product { ${PRODUCT_STATE_FIELDS} }
              userErrors { field message code }
            }
          }`,
          {
            input: built.input,
            identifier: existing ? { id: existing.id } : null,
          },
        );

        const { product: saved, userErrors } = data.productSet;
        if (userErrors.length || !saved) {
          throw new Error(
            userErrors.map((error) => `${error.field?.join(".") ?? ""} ${error.message}`.trim()).join("; ") ||
              "Geen product teruggekregen.",
          );
        }

        // Nieuwe foto's koppelen aan hun Stitch-asset (in volgorde van verzenden).
        const nextMediaMap: Record<string, string> = {};
        const savedMediaIds = saved.media.nodes.map((media) => media.id);
        for (const [assetId, mediaId] of Object.entries(mediaMap)) {
          if (savedMediaIds.includes(mediaId) && product.media.some((media) => media.assetId === assetId)) {
            nextMediaMap[assetId] = mediaId;
          }
        }
        const kept = new Set(built.keptMediaIds);
        const added = savedMediaIds.filter((id) => !kept.has(id));
        built.newMedia.forEach((media, index) => {
          if (added[index]) nextMediaMap[media.assetId] = added[index];
        });

        const { error: upsertError } = await supabase.from("shopify_product_links").upsert({
          organization_id: organizationId,
          product_id: product.id,
          shopify_product_id: saved.id,
          shopify_handle: saved.handle,
          media_map: nextMediaMap,
          last_synced_at: new Date().toISOString(),
        });
        if (upsertError) throw new Error(`koppeling opslaan: ${upsertError.message}`);

        const variantIdBySku = new Map(product.variants.map((variant) => [variant.sku, variant.id]));
        const variantLinks = saved.variants.nodes
          .filter((variant) => variant.sku && variantIdBySku.has(variant.sku))
          .map((variant) => ({
            organization_id: organizationId,
            variant_id: variantIdBySku.get(variant.sku as string) as string,
            shopify_product_id: saved.id,
            shopify_variant_id: variant.id,
            shopify_inventory_item_id: variant.inventoryItem.id,
            last_synced_at: new Date().toISOString(),
          }));
        if (variantLinks.length) {
          const { error: variantError } = await supabase
            .from("shopify_variant_links")
            .upsert(variantLinks);
          if (variantError) throw new Error(`variantkoppeling opslaan: ${variantError.message}`);
        }

        item.shopifyProductId = saved.id;
        if (!existing) {
          try {
            if (!webshopPublication) throw new Error(webshopProblem);
            await publishToWebshop(config, saved.id, webshopPublication);
          } catch (error) {
            result.log.push({
              level: "warn",
              productCode: product.code,
              message: `Staat actief, maar niet in het kanaal Webshop: ${
                error instanceof Error ? error.message : String(error)
              }. Vink Webshop aan bij het product in Shopify, of geef de app het recht write_publications.`,
            });
          }
        }
        item.result = "ok";
      } catch (error) {
        item.result = "error";
        item.error = error instanceof Error ? error.message : String(error);
      }
    }

    // Niet meer actief in Stitch: in Shopify op concept zetten.
    for (const item of plan.filter((entry) => entry.action === "draft")) {
      if (item.previousStatus !== "ACTIVE") {
        item.reason = `${item.reason}; ${
          item.previousStatus ? "staat al op concept" : "niet gevonden in Shopify"
        }`;
        continue;
      }
      if (dryRun || !item.shopifyProductId) continue;
      try {
        const data = await shopifyGraphQL<{
          productUpdate: { userErrors: Array<{ message: string }> };
        }>(
          config,
          `mutation StitchProductDraft($product: ProductUpdateInput!) {
            productUpdate(product: $product) { userErrors { message } }
          }`,
          { product: { id: item.shopifyProductId, status: "DRAFT" } },
        );
        if (data.productUpdate.userErrors.length) {
          throw new Error(data.productUpdate.userErrors.map((error) => error.message).join("; "));
        }
        item.result = "ok";
      } catch (error) {
        // Bestaat het product niet meer in Shopify, dan is er niets te doen.
        item.result = "error";
        item.error = error instanceof Error ? error.message : String(error);
      }
    }

    const count = (action: ProductPlanItem["action"]) =>
      plan.filter((entry) => entry.action === action).length;
    const errors = plan.filter((entry) => entry.result === "error").length;
    result.summary = {
      create: count("create"),
      update: count("update"),
      draft: plan.filter((entry) => entry.action === "draft" && entry.previousStatus === "ACTIVE").length,
      alreadyDraft: plan.filter((entry) => entry.action === "draft" && entry.previousStatus !== "ACTIVE").length,
      reactivate: plan.filter((entry) => entry.reactivate).length,
      skip: count("skip"),
      errors,
    };
    result.status = errors === 0 ? "success" : errors < plan.length ? "partial" : "failed";
  } catch (error) {
    result.status = "failed";
    result.log.push({
      level: "error",
      message: error instanceof Error ? error.message : String(error),
    });
  }

  await finishRun(supabase, result);
  return result;
}

export async function runInventorySync(
  supabase: SupabaseClient,
  organizationId: string,
  userId: string,
  { dryRun }: { dryRun: boolean },
): Promise<SyncResult> {
  const config = requireConfig();
  const runId = await startRun(supabase, organizationId, userId, "inventory", dryRun);
  const result: SyncResult = {
    runId,
    kind: "inventory",
    dryRun,
    status: "success",
    location: null,
    summary: {},
    inventory: [],
    log: [],
  };

  try {
    const location = await resolveLocation(config);
    result.location = location;

    const products = await loadSellableProducts(supabase, organizationId);
    const activeVariants = new Map<string, { sku: string; productCode: string }>();
    for (const product of products) {
      if (ineligibleReason(product)) continue;
      for (const variant of product.variants) {
        activeVariants.set(variant.id, { sku: variant.sku, productCode: product.code });
      }
    }

    const { data: links, error: linkError } = await supabase
      .from("shopify_variant_links")
      .select("variant_id, shopify_product_id, shopify_variant_id, shopify_inventory_item_id, last_quantity")
      .eq("organization_id", organizationId);
    if (linkError) throw new Error(linkError.message);

    const variantLinks = ((links ?? []) as VariantLinkRow[]).filter((link) =>
      activeVariants.has(link.variant_id),
    );
    if (variantLinks.length === 0) {
      result.log.push({
        level: "warn",
        message: "Nog geen gekoppelde varianten. Synchroniseer eerst de artikelen.",
      });
    }

    const stock = await loadWebshopStock(
      supabase,
      organizationId,
      variantLinks.map((link) => link.variant_id),
    );

    // Huidige Shopify-voorraad op de locatie lezen.
    const currentByItem = new Map<string, number | null>();
    for (const group of chunk(variantLinks.map((link) => link.shopify_inventory_item_id), 100)) {
      const data = await shopifyGraphQL<{
        nodes: Array<{
          id: string;
          inventoryLevel: { quantities: Array<{ name: string; quantity: number }> } | null;
        } | null>;
      }>(
        config,
        `query StitchInventoryLevels($ids: [ID!]!, $locationId: ID!) {
          nodes(ids: $ids) {
            ... on InventoryItem {
              id
              inventoryLevel(locationId: $locationId) {
                quantities(names: ["available"]) { name quantity }
              }
            }
          }
        }`,
        { ids: group, locationId: location.id },
      );
      for (const node of data.nodes) {
        if (!node?.id) continue;
        currentByItem.set(
          node.id,
          node.inventoryLevel
            ? node.inventoryLevel.quantities.find((quantity) => quantity.name === "available")?.quantity ?? 0
            : null,
        );
      }
    }

    const plan = result.inventory as InventoryPlanItem[];
    const changes: Array<{ link: VariantLinkRow; item: InventoryPlanItem }> = [];

    for (const link of variantLinks) {
      const info = activeVariants.get(link.variant_id)!;
      const figures = stock.get(link.variant_id);
      if (!currentByItem.has(link.shopify_inventory_item_id)) {
        result.log.push({
          level: "warn",
          sku: info.sku,
          message: "Variant niet gevonden in Shopify; synchroniseer de artikelen opnieuw.",
        });
        continue;
      }
      const item: InventoryPlanItem = {
        sku: info.sku,
        productCode: info.productCode,
        current: currentByItem.get(link.shopify_inventory_item_id) ?? null,
        target: figures?.webshop ?? 0,
        purchased: figures?.purchased ?? 0,
        sold: figures?.sold ?? 0,
        onHand: figures?.onHand ?? 0,
        reserved: figures?.reserved ?? 0,
      };
      plan.push(item);
      if (item.current !== item.target) changes.push({ link, item });
    }

    if (!dryRun && changes.length) {
      // Varianten die nog niet op de locatie staan eerst activeren.
      for (const { link, item } of changes.filter((change) => change.item.current === null)) {
        const data = await shopifyGraphQL<{
          inventoryActivate: { userErrors: Array<{ message: string }> };
        }>(
          config,
          `mutation StitchActivate($inventoryItemId: ID!, $locationId: ID!) {
            inventoryActivate(inventoryItemId: $inventoryItemId, locationId: $locationId) {
              userErrors { message }
            }
          }`,
          { inventoryItemId: link.shopify_inventory_item_id, locationId: location.id },
        );
        if (data.inventoryActivate.userErrors.length) {
          item.result = "error";
          result.log.push({
            level: "error",
            sku: item.sku,
            message: data.inventoryActivate.userErrors.map((error) => error.message).join("; "),
          });
        }
      }

      const toSet = changes.filter((change) => change.item.result !== "error");
      for (const group of chunk(toSet, 250)) {
        try {
          const data = await shopifyGraphQL<{
            inventorySetQuantities: {
              userErrors: Array<{ message: string; field: string[] | null }>;
            };
          }>(
            config,
            `mutation StitchSetQuantities($input: InventorySetQuantitiesInput!, $key: String!) {
              inventorySetQuantities(input: $input) @idempotent(key: $key) {
                userErrors { field message }
              }
            }`,
            {
              key: randomUUID(),
              input: {
                name: "available",
                reason: "correction",
                referenceDocumentUri: `gid://stitch/ShopifySyncRun/${runId}`,
                quantities: group.map(({ link, item }) => ({
                  inventoryItemId: link.shopify_inventory_item_id,
                  locationId: location.id,
                  quantity: item.target,
                  changeFromQuantity: null,
                })),
              },
            },
          );
          if (data.inventorySetQuantities.userErrors.length) {
            throw new Error(
              data.inventorySetQuantities.userErrors.map((error) => error.message).join("; "),
            );
          }
          for (const { link, item } of group) {
            item.result = "ok";
            await supabase
              .from("shopify_variant_links")
              .update({ last_quantity: item.target, last_synced_at: new Date().toISOString() })
              .eq("organization_id", organizationId)
              .eq("variant_id", link.variant_id);
          }
        } catch (error) {
          for (const { item } of group) item.result = "error";
          result.log.push({
            level: "error",
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }

    const errors = plan.filter((item) => item.result === "error").length;
    result.summary = {
      variants: plan.length,
      changes: changes.length,
      forSale: plan.reduce((total, item) => total + item.target, 0),
      errors,
    };
    result.status = errors === 0 ? "success" : errors < changes.length ? "partial" : "failed";
  } catch (error) {
    result.status = "failed";
    result.log.push({
      level: "error",
      message: error instanceof Error ? error.message : String(error),
    });
  }

  await finishRun(supabase, result);
  return result;
}
