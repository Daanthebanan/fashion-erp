import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Plaats voor een extra packshot: achter de packshots die er al staan en
 * voor de modelfoto's (volgorde 10).
 */
export async function nextPackshotSortOrder(
  supabase: SupabaseClient,
  organizationId: string,
  articleId: string,
) {
  const { data, error } = await supabase
    .from("media_asset_links")
    .select("sort_order")
    .eq("organization_id", organizationId)
    .eq("entity_type", "PRODUCT")
    .eq("entity_id", articleId)
    .eq("role", "PACKSHOT")
    .order("sort_order", { ascending: false })
    .limit(1);

  if (error) throw new Error(error.message);

  return Math.min(9, Number(data?.[0]?.sort_order ?? 0) + 1);
}
