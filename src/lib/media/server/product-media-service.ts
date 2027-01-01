import type { SupabaseClient } from "@supabase/supabase-js";

type DatabaseRow = Record<string, unknown>;

export type PrimaryProductMedia = {
  assetId: string;
  imageUrl: string;
  name: string;
  versionNumber: number;
};

export type PrimaryProductMediaMap = Record<
  string,
  PrimaryProductMedia
>;

type GetPrimaryProductImagesOptions = {
  supabase: SupabaseClient;
  organizationId: string;
  productIds: string[];
  signedUrlExpiresInSeconds?: number;
};

function asString(value: unknown) {
  return String(value ?? "").trim();
}

function normalizeProductIds(productIds: string[]) {
  return [
    ...new Set(
      productIds
        .map((productId) => asString(productId))
        .filter(Boolean),
    ),
  ];
}

export async function getPrimaryProductImages({
  supabase,
  organizationId,
  productIds,
  signedUrlExpiresInSeconds = 60 * 60,
}: GetPrimaryProductImagesOptions): Promise<PrimaryProductMediaMap> {
  const normalizedOrganizationId =
    asString(organizationId);
  const normalizedProductIds =
    normalizeProductIds(productIds);

  if (
    !normalizedOrganizationId ||
    normalizedProductIds.length === 0
  ) {
    return {};
  }

  const { data: links, error } = await supabase
    .from("media_asset_links")
    .select(
      `
      entity_id,
      is_primary,
      sort_order,
      media_assets (
        id,
        storage_bucket,
        storage_path,
        name,
        version_number
      )
    `,
    )
    .eq(
      "organization_id",
      normalizedOrganizationId,
    )
    .eq("entity_type", "PRODUCT")
    .in("entity_id", normalizedProductIds)
    .order("is_primary", {
      ascending: false,
    })
    .order("sort_order", {
      ascending: true,
    });

  if (error) {
    throw new Error(error.message);
  }

  // First pass: pick the primary asset per product (no network calls yet),
  // grouped by storage bucket so the signed URLs for an entire catalog can
  // be requested in one call per bucket instead of one call per product.
  type PendingAsset = {
    productId: string;
    storagePath: string;
    assetId: string;
    name: string;
    versionNumber: number;
  };

  const pendingByBucket = new Map<string, PendingAsset[]>();
  const seenProductIds = new Set<string>();

  for (const rawLink of links ?? []) {
    const link = rawLink as unknown as DatabaseRow;
    const productId = asString(link.entity_id);

    if (!productId || seenProductIds.has(productId)) {
      continue;
    }

    const relatedAssets = link.media_assets;
    const rawAsset = Array.isArray(relatedAssets)
      ? relatedAssets[0]
      : relatedAssets;

    if (
      !rawAsset ||
      typeof rawAsset !== "object"
    ) {
      continue;
    }

    const asset =
      rawAsset as unknown as DatabaseRow;

    const storageBucket = asString(
      asset.storage_bucket,
    );
    const storagePath = asString(
      asset.storage_path,
    );

    if (!storageBucket || !storagePath) {
      continue;
    }

    seenProductIds.add(productId);

    const bucketList = pendingByBucket.get(storageBucket) ?? [];
    bucketList.push({
      productId,
      storagePath,
      assetId: asString(asset.id),
      name: asString(asset.name),
      versionNumber: Number(asset.version_number ?? 1),
    });
    pendingByBucket.set(storageBucket, bucketList);
  }

  const result: PrimaryProductMediaMap = {};

  for (const [storageBucket, pending] of pendingByBucket) {
    const { data: signedUrls, error: signedUrlError } =
      await supabase.storage
        .from(storageBucket)
        .createSignedUrls(
          pending.map((item) => item.storagePath),
          signedUrlExpiresInSeconds,
        );

    if (signedUrlError || !signedUrls) {
      continue;
    }

    pending.forEach((item, index) => {
      const signed = signedUrls[index];

      if (!signed || signed.error || !signed.signedUrl) {
        return;
      }

      result[item.productId] = {
        assetId: item.assetId,
        imageUrl: signed.signedUrl,
        name: item.name,
        versionNumber: item.versionNumber,
      };
    });
  }

  return result;
}

export type ProductColorImageRequest = {
  productId: string;
  color: string;
};

export function getProductColorMediaKey(
  productId: string,
  color: string,
) {
  return `${asString(productId)}::${asString(color).toLowerCase()}`;
}

type GetProductColorImagesOptions = {
  supabase: SupabaseClient;
  organizationId: string;
  items: ProductColorImageRequest[];
  signedUrlExpiresInSeconds?: number;
};

/**
 * Foto per artikel + kleur, bijvoorbeeld voor de orderbevestiging.
 * Volgorde: hoofdfoto van die kleur (is_color_primary), dan een packshot
 * van die kleur, dan een andere goedgekeurde foto van die kleur. Heeft de
 * kleur geen foto, dan de hoofdfoto van het artikel.
 * Resultaat per sleutel uit getProductColorMediaKey.
 */
export async function getProductColorImages({
  supabase,
  organizationId,
  items,
  signedUrlExpiresInSeconds = 60 * 60,
}: GetProductColorImagesOptions): Promise<PrimaryProductMediaMap> {
  const normalizedOrganizationId =
    asString(organizationId);
  const requests = items
    .map((item) => ({
      productId: asString(item.productId),
      color: asString(item.color),
    }))
    .filter((item) => item.productId);

  if (!normalizedOrganizationId || requests.length === 0) {
    return {};
  }

  const productIds = normalizeProductIds(
    requests.map((item) => item.productId),
  );

  const { data: links, error } = await supabase
    .from("media_asset_links")
    .select(
      `
      entity_id,
      role,
      is_primary,
      sort_order,
      color_name,
      is_color_primary,
      media_assets (
        id,
        storage_bucket,
        storage_path,
        name,
        version_number,
        status,
        kind,
        archived_at
      )
    `,
    )
    .eq("organization_id", normalizedOrganizationId)
    .eq("entity_type", "PRODUCT")
    .in("entity_id", productIds)
    .not("color_name", "is", null)
    .order("is_primary", { ascending: false })
    .order("sort_order", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  type ColorCandidate = {
    rank: number;
    storageBucket: string;
    storagePath: string;
    assetId: string;
    name: string;
    versionNumber: number;
  };

  const bestByKey = new Map<string, ColorCandidate>();

  for (const rawLink of links ?? []) {
    const link = rawLink as unknown as DatabaseRow;
    const relatedAssets = link.media_assets;
    const rawAsset = Array.isArray(relatedAssets)
      ? relatedAssets[0]
      : relatedAssets;

    if (!rawAsset || typeof rawAsset !== "object") {
      continue;
    }

    const asset = rawAsset as unknown as DatabaseRow;

    if (
      asString(asset.status) !== "APPROVED" ||
      (asString(asset.kind) &&
        asString(asset.kind) !== "IMAGE") ||
      asset.archived_at
    ) {
      continue;
    }

    const storageBucket = asString(asset.storage_bucket);
    const storagePath = asString(asset.storage_path);

    if (!storageBucket || !storagePath) {
      continue;
    }

    const key = getProductColorMediaKey(
      asString(link.entity_id),
      asString(link.color_name),
    );
    const rank =
      link.is_color_primary === true
        ? 0
        : asString(link.role) === "PACKSHOT"
          ? 1
          : 2;
    const current = bestByKey.get(key);

    // Links komen al gesorteerd binnen; alleen een betere rang vervangt.
    if (current && current.rank <= rank) {
      continue;
    }

    bestByKey.set(key, {
      rank,
      storageBucket,
      storagePath,
      assetId: asString(asset.id),
      name: asString(asset.name),
      versionNumber: Number(asset.version_number ?? 1),
    });
  }

  const result: PrimaryProductMediaMap = {};
  const requestedKeys = new Set(
    requests.map((item) =>
      getProductColorMediaKey(item.productId, item.color),
    ),
  );
  const pendingByBucket = new Map<
    string,
    Array<{ key: string; candidate: ColorCandidate }>
  >();

  for (const key of requestedKeys) {
    const candidate = bestByKey.get(key);

    if (!candidate) {
      continue;
    }

    const list =
      pendingByBucket.get(candidate.storageBucket) ?? [];
    list.push({ key, candidate });
    pendingByBucket.set(candidate.storageBucket, list);
  }

  for (const [storageBucket, pending] of pendingByBucket) {
    const { data: signedUrls, error: signedUrlError } =
      await supabase.storage
        .from(storageBucket)
        .createSignedUrls(
          pending.map((item) => item.candidate.storagePath),
          signedUrlExpiresInSeconds,
        );

    if (signedUrlError || !signedUrls) {
      continue;
    }

    pending.forEach((item, index) => {
      const signed = signedUrls[index];

      if (!signed || signed.error || !signed.signedUrl) {
        return;
      }

      result[item.key] = {
        assetId: item.candidate.assetId,
        imageUrl: signed.signedUrl,
        name: item.candidate.name,
        versionNumber: item.candidate.versionNumber,
      };
    });
  }

  // Kleuren zonder eigen foto: hoofdfoto van het artikel.
  const missing = requests.filter(
    (item) =>
      !result[
        getProductColorMediaKey(item.productId, item.color)
      ],
  );

  if (missing.length > 0) {
    const primary = await getPrimaryProductImages({
      supabase,
      organizationId: normalizedOrganizationId,
      productIds: missing.map((item) => item.productId),
      signedUrlExpiresInSeconds,
    });

    missing.forEach((item) => {
      const media = primary[item.productId];

      if (media) {
        result[
          getProductColorMediaKey(item.productId, item.color)
        ] = media;
      }
    });
  }

  return result;
}
