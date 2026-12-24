import { NextResponse } from "next/server";
import {
  AiStudioApiError,
  aiStudioErrorResponse,
  asText,
  getAiStudioContext,
} from "@/lib/ai-studio/server";
import { parseOutfitArticles } from "@/lib/ai-studio/model-studio";
import { NO_COLOR } from "@/lib/ai-studio/photo-color";
import {
  PHOTO_COLOR_MIGRATION_MESSAGE,
  findArticleColor,
  isMissingPhotoColorSchema,
} from "@/lib/ai-studio/photo-color-server";

function databaseError(message: string) {
  return new AiStudioApiError(
    isMissingPhotoColorSchema(message) ? PHOTO_COLOR_MIGRATION_MESSAGE : message,
    isMissingPhotoColorSchema(message) ? 503 : 500,
  );
}

/**
 * Legt de kleur van een foto vast, of maakt hem leeg. Bij een modelfoto geldt
 * de kleur voor één kledingstuk uit de outfit (articleId).
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const jobId = asText((await context.params).id);
    const body = (await request.json().catch(() => null)) as {
      articleId?: unknown;
      color?: unknown;
    } | null;
    if (!jobId || !body) throw new AiStudioApiError("Ongeldig verzoek.");

    const { supabase, organizationId } = await getAiStudioContext();
    const { data: job, error: jobError } = await supabase
      .from("ai_studio_jobs")
      .select("*")
      .eq("organization_id", organizationId)
      .eq("id", jobId)
      .maybeSingle();

    if (jobError) throw databaseError(jobError.message);
    if (!job) throw new AiStudioApiError("De foto is niet gevonden.", 404);

    const isModelShot = job.job_type === "MODEL_SHOT";
    const outfit = isModelShot ? parseOutfitArticles(job.outfit_articles) : [];
    const articleId = asText(body.articleId) || asText(job.article_id);
    if (
      !articleId ||
      (outfit.length > 0
        ? !outfit.some((article) => article.id === articleId)
        : articleId !== asText(job.article_id))
    ) {
      throw new AiStudioApiError("Deze foto hoort niet bij dat artikel.");
    }

    const name = asText(body.color);
    const color = name
      ? await findArticleColor(supabase, organizationId, articleId, name)
      : NO_COLOR;
    if (!color) {
      throw new AiStudioApiError(`${name} is geen kleur van dit artikel.`);
    }

    // Een andere kleur is niet vanzelf de hoofdfoto van die kleur.
    const columns = {
      color_id: color.id || null,
      color_name: color.name || null,
      is_color_primary: false,
      updated_at: new Date().toISOString(),
    };

    const { error: updateError } = await supabase
      .from("ai_studio_jobs")
      .update(
        outfit.length > 0
          ? {
              outfit_articles: outfit.map((article) =>
                article.id === articleId
                  ? { ...article, colorId: color.id, colorName: color.name }
                  : article,
              ),
              updated_at: columns.updated_at,
            }
          : columns,
      )
      .eq("organization_id", organizationId)
      .eq("id", jobId);
    if (updateError) throw databaseError(updateError.message);

    const { data: assets, error: assetError } = await supabase
      .from("media_assets")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("ai_job_id", jobId);
    if (assetError) throw databaseError(assetError.message);

    if (assets && assets.length > 0) {
      const { error: linkError } = await supabase
        .from("media_asset_links")
        .update(columns)
        .eq("organization_id", organizationId)
        .eq("entity_type", "PRODUCT")
        .eq("entity_id", articleId)
        .in(
          "asset_id",
          assets.map((asset) => asset.id),
        );
      if (linkError) throw databaseError(linkError.message);
    }

    return NextResponse.json({ id: jobId, articleId, color });
  } catch (error) {
    return aiStudioErrorResponse(error, "De kleur kon niet worden opgeslagen.");
  }
}
