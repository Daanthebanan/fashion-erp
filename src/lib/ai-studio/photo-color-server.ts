import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveArticleColors, sameColorName, type PhotoColor } from "./photo-color";

export const PHOTO_COLOR_MIGRATION_MESSAGE =
  "Kleur per foto werkt pas na de databasewijziging 202612240001_photo_colors.sql. Voer die uit in de Supabase SQL Editor.";

/** Herkent de fout die Supabase geeft zolang de kleurmigratie niet is uitgevoerd. */
export function isMissingPhotoColorSchema(message: string) {
  return (
    /color_id|color_name|color_key|is_color_primary/.test(message) &&
    /does not exist|could not find|schema cache/i.test(message)
  );
}

export async function loadMasterColors(
  supabase: SupabaseClient,
  organizationId: string,
): Promise<PhotoColor[]> {
  const { data, error } = await supabase
    .from("shared_application_state")
    .select("storage_value")
    .eq("organization_id", organizationId)
    .eq("storage_key", "stitch-master-data-v1")
    .maybeSingle();

  // Zonder stamgegevens zouden we een kleur zonder vast id opslaan.
  if (error) throw new Error(`Kleuren laden is mislukt: ${error.message}`);

  try {
    const items = JSON.parse(String(data?.storage_value ?? "{}")).colorFamilies;
    return (Array.isArray(items) ? items : [])
      .map((item) => ({
        id: String(item?.id ?? "").trim(),
        name: String(item?.name ?? "").trim(),
      }))
      .filter((item) => item.id && item.name);
  } catch {
    return [];
  }
}

/** Kleuren per artikel, zoals op het artikel aangevinkt. */
export async function loadArticleColors(
  supabase: SupabaseClient,
  organizationId: string,
  articleIds: string[],
  masterColors: PhotoColor[],
) {
  const result: Record<string, PhotoColor[]> = {};
  const ids = [...new Set(articleIds.filter(Boolean))];
  if (ids.length === 0) return result;

  const { data, error } = await supabase
    .from("products")
    .select("id, colors:profile->colors")
    .eq("organization_id", organizationId)
    .in("id", ids);

  if (error) throw new Error(`Artikelkleuren laden is mislukt: ${error.message}`);

  for (const row of data ?? []) {
    result[String(row.id)] = resolveArticleColors(row.colors, masterColors);
  }
  return result;
}

/** Zoekt een gekozen kleurnaam op bij het artikel; null als die er niet bij hoort. */
export async function findArticleColor(
  supabase: SupabaseClient,
  organizationId: string,
  articleId: string,
  colorName: string,
) {
  const masterColors = await loadMasterColors(supabase, organizationId);
  const colors = await loadArticleColors(
    supabase,
    organizationId,
    [articleId],
    masterColors,
  );
  return (
    (colors[articleId] ?? []).find((color) => sameColorName(color.name, colorName)) ?? null
  );
}
