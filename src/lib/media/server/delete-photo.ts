import type { SupabaseClient } from "@supabase/supabase-js";

type StoredFile = { bucket: string; path: string };

const DEFAULT_BUCKET = "ai-studio";

/** De kolommen van een AI-opdracht die naar een bestand wijzen. */
const JOB_FILE_COLUMNS = [
  ["source_bucket", "source_path"],
  ["processed_source_bucket", "processed_source_path"],
  ["result_bucket", "result_path"],
] as const;

/** Alle bestanden waar een AI-opdracht naar verwijst. */
export function jobFiles(row: Record<string, unknown>): StoredFile[] {
  return JOB_FILE_COLUMNS.flatMap(([bucketColumn, pathColumn]) => {
    const path = String(row[pathColumn] ?? "").trim();
    return path
      ? [{ bucket: String(row[bucketColumn] ?? "").trim() || DEFAULT_BUCKET, path }]
      : [];
  });
}

async function isFileInUse(
  supabase: SupabaseClient,
  organizationId: string,
  path: string,
) {
  const lookups = await Promise.all([
    ...JOB_FILE_COLUMNS.map(([, column]) =>
      supabase
        .from("ai_studio_jobs")
        .select("id")
        .eq("organization_id", organizationId)
        .eq(column, path)
        .limit(1),
    ),
    supabase
      .from("media_assets")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("storage_path", path)
      .limit(1),
  ]);

  // Bij twijfel laten staan: een bestand te veel is te herstellen, een te weinig niet.
  return lookups.some(({ data, error }) => Boolean(error) || (data?.length ?? 0) > 0);
}

/**
 * Wist alleen bestanden die nergens meer voor nodig zijn. Een verbeterde
 * versie heeft de foto van de vorige versie als bron, dus zonder deze controle
 * verdwijnt die vorige foto mee. Roep dit aan nadat de rijen zijn verwijderd.
 */
export async function removeUnusedFiles(
  supabase: SupabaseClient,
  organizationId: string,
  files: StoredFile[],
) {
  const unique = new Map(files.map((file) => [`${file.bucket}::${file.path}`, file]));

  for (const { bucket, path } of unique.values()) {
    if (await isFileInUse(supabase, organizationId, path)) continue;
    const { error } = await supabase.storage.from(bucket).remove([path]);
    // De foto is al uit STiTch weg; een achtergebleven bestand kan geen kwaad.
    if (error) console.error(`Bestand verwijderen mislukt (${path}):`, error.message);
  }
}

/** Een artikel zonder hoofdafbeelding krijgt de eerstvolgende foto. */
export async function ensurePrimaryImages(
  supabase: SupabaseClient,
  organizationId: string,
  productIds: string[],
) {
  for (const productId of [
    ...new Set(productIds.filter(Boolean)),
  ]) {
    const { data: currentPrimary } =
      await supabase
        .from("media_asset_links")
        .select("id")
        .eq("organization_id", organizationId)
        .eq("entity_type", "PRODUCT")
        .eq("entity_id", productId)
        .eq("is_primary", true)
        .limit(1)
        .maybeSingle();

    if (currentPrimary) {
      continue;
    }

    const { data: replacement, error } =
      await supabase
        .from("media_asset_links")
        .select("id")
        .eq("organization_id", organizationId)
        .eq("entity_type", "PRODUCT")
        .eq("entity_id", productId)
        .order("sort_order", {
          ascending: true,
        })
        .order("created_at", {
          ascending: true,
        })
        .limit(1)
        .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    if (!replacement) {
      continue;
    }

    const { error: updateError } =
      await supabase
        .from("media_asset_links")
        .update({
          is_primary: true,
          updated_at: new Date().toISOString(),
        })
        .eq("organization_id", organizationId)
        .eq("id", replacement.id);

    if (updateError) {
      throw new Error(updateError.message);
    }
  }
}
