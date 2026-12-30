import { NextResponse } from "next/server";
import {
  AiStudioApiError,
  aiStudioErrorResponse,
  asText,
  getAiStudioContext,
  type AiStudioApiContext,
} from "@/lib/ai-studio/server";
import { findArticleColor } from "@/lib/ai-studio/photo-color-server";
import { nextPackshotSortOrder } from "@/lib/media/server/packshot-order";

function check(error: { message: string } | null) {
  if (error) throw new AiStudioApiError(error.message, 500);
}

/** Het oude artikel is zijn hoofdafbeelding kwijt: de volgende packshot neemt het over. */
async function promoteNextPackshot(
  supabase: AiStudioApiContext["supabase"],
  organizationId: string,
  articleId: string,
) {
  const { data: links, error } = await supabase
    .from("media_asset_links")
    .select("id, asset_id, is_primary")
    .eq("organization_id", organizationId)
    .eq("entity_type", "PRODUCT")
    .eq("entity_id", articleId)
    .eq("role", "PACKSHOT")
    .order("sort_order", { ascending: true });
  check(error);

  if (links?.some((link) => link.is_primary)) return false;
  const next = links?.[0];
  if (!next) return false;

  const now = new Date().toISOString();
  const { error: linkError } = await supabase
    .from("media_asset_links")
    .update({ is_primary: true, updated_at: now })
    .eq("organization_id", organizationId)
    .eq("id", next.id);
  check(linkError);

  const { data: asset, error: assetError } = await supabase
    .from("media_assets")
    .select("ai_job_id")
    .eq("organization_id", organizationId)
    .eq("id", next.asset_id)
    .maybeSingle();
  check(assetError);

  // Een zelf geüploade foto heeft geen AI-opdracht.
  if (asset?.ai_job_id) {
    const { error: clearError } = await supabase
      .from("ai_studio_jobs")
      .update({ is_primary: false, updated_at: now })
      .eq("organization_id", organizationId)
      .eq("article_id", articleId)
      .eq("job_type", "PRODUCT_SHOT")
      .eq("is_primary", true);
    check(clearError);

    const { error: jobError } = await supabase
      .from("ai_studio_jobs")
      .update({ is_primary: true, updated_at: now })
      .eq("organization_id", organizationId)
      .eq("id", asset.ai_job_id);
    check(jobError);
  }
  return true;
}

/**
 * Verplaatst een packshot naar een ander artikel, met zijn plek in het Media
 * Center. Daar wordt hij een extra foto, nooit vanzelf de hoofdafbeelding.
 * Eerst de koppelingen, dan de opdracht: gaat er halverwege iets mis, dan
 * maakt opnieuw proberen het af.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const jobId = asText((await context.params).id);
    const body = (await request.json().catch(() => null)) as {
      articleId?: unknown;
    } | null;
    const targetId = asText(body?.articleId);
    if (!jobId || !targetId) throw new AiStudioApiError("Kies een artikel.");

    const { supabase, organizationId } = await getAiStudioContext();

    const { data: job, error: jobError } = await supabase
      .from("ai_studio_jobs")
      .select("*")
      .eq("organization_id", organizationId)
      .eq("id", jobId)
      .maybeSingle();
    check(jobError);
    if (!job) throw new AiStudioApiError("De foto is niet gevonden.", 404);
    if (job.job_type !== "PRODUCT_SHOT") {
      throw new AiStudioApiError("Alleen een packshot kan worden verplaatst.");
    }

    const previousId = asText(job.article_id);
    if (previousId === targetId) {
      throw new AiStudioApiError("De foto staat al bij dit artikel.");
    }

    const { data: article, error: articleError } = await supabase
      .from("products")
      .select("id, product_code, name")
      .eq("organization_id", organizationId)
      .eq("id", targetId)
      .maybeSingle();
    check(articleError);
    if (!article) {
      throw new AiStudioApiError("Het gekozen artikel bestaat niet meer.", 404);
    }

    // De kleur gaat alleen mee als het nieuwe artikel die ook heeft.
    const previousColor = asText(job.color_name);
    const color = previousColor
      ? await findArticleColor(supabase, organizationId, targetId, previousColor)
      : null;

    const { data: latest, error: versionError } = await supabase
      .from("ai_studio_jobs")
      .select("version_number")
      .eq("organization_id", organizationId)
      .eq("article_id", targetId)
      .eq("job_type", "PRODUCT_SHOT")
      .order("version_number", { ascending: false })
      .limit(1);
    check(versionError);
    const versionNumber = Number(latest?.[0]?.version_number ?? 0) + 1;

    const { data: assets, error: assetError } = await supabase
      .from("media_assets")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("ai_job_id", jobId);
    check(assetError);

    const now = new Date().toISOString();
    const colorColumns = {
      color_id: color?.id || null,
      color_name: color?.name || null,
      is_color_primary: false,
    };
    let wasPrimary = Boolean(job.is_primary);

    for (const asset of assets ?? []) {
      const { data: links, error: linksError } = await supabase
        .from("media_asset_links")
        .select("id, entity_id, role, is_primary")
        .eq("organization_id", organizationId)
        .eq("asset_id", asset.id)
        .eq("entity_type", "PRODUCT");
      check(linksError);

      for (const link of links ?? []) {
        if (link.entity_id !== previousId) continue;
        wasPrimary ||= Boolean(link.is_primary);
        const alreadyLinked = links?.some(
          (item) => item.entity_id === targetId && item.role === link.role,
        );
        const { error: linkError } = alreadyLinked
          ? await supabase
              .from("media_asset_links")
              .delete()
              .eq("organization_id", organizationId)
              .eq("id", link.id)
          : await supabase
              .from("media_asset_links")
              .update({
                entity_id: targetId,
                is_primary: false,
                sort_order: await nextPackshotSortOrder(
                  supabase,
                  organizationId,
                  targetId,
                ),
                ...colorColumns,
                updated_at: now,
              })
              .eq("organization_id", organizationId)
              .eq("id", link.id);
        check(linkError);
      }

      const { error: renameError } = await supabase
        .from("media_assets")
        .update({
          name: `${asText(article.product_code)}-packshot-v${versionNumber}.png`,
          description: `AI-packshot voor ${asText(article.name)}`,
          version_number: versionNumber,
          is_primary: false,
          updated_at: now,
        })
        .eq("organization_id", organizationId)
        .eq("id", asset.id);
      check(renameError);
    }

    const { error: moveError } = await supabase
      .from("ai_studio_jobs")
      .update({
        article_id: targetId,
        article_code: article.product_code ?? "",
        article_name: article.name ?? "",
        version_number: versionNumber,
        is_primary: false,
        ...colorColumns,
        updated_at: now,
      })
      .eq("organization_id", organizationId)
      .eq("id", jobId);
    check(moveError);

    const promoted =
      wasPrimary && previousId
        ? await promoteNextPackshot(supabase, organizationId, previousId)
        : false;

    // Modelfoto's van deze packshot blijven bij het oude artikel staan.
    const { data: modelShots, error: modelError } = await supabase
      .from("ai_studio_jobs")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("job_type", "MODEL_SHOT")
      .contains("source_job_ids", [jobId]);
    check(modelError);

    return NextResponse.json({
      id: jobId,
      articleId: targetId,
      articleCode: asText(article.product_code),
      articleName: asText(article.name),
      versionNumber,
      colorKept: Boolean(color),
      colorCleared: Boolean(previousColor && !color),
      wasPrimary,
      promoted,
      modelShots: modelShots?.length ?? 0,
    });
  } catch (error) {
    return aiStudioErrorResponse(error, "De foto kon niet worden verplaatst.");
  }
}
