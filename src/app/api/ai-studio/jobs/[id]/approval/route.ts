import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  createMediaAssetLink,
  createAndLinkMediaAsset,
} from "@/lib/media/server";
import {
  NO_COLOR,
  currentPhotoColor,
  photoColorKey,
} from "@/lib/ai-studio/photo-color";
import {
  PHOTO_COLOR_MIGRATION_MESSAGE,
  isMissingPhotoColorSchema,
} from "@/lib/ai-studio/photo-color-server";
import {
  parseOutfitArticles,
  poseLabel,
} from "@/lib/ai-studio/model-studio";

type ApiContext = {
  supabase: Awaited<ReturnType<typeof createClient>>;
  organizationId: string;
  userId: string;
};

type ApprovalRequest = {
  approved?: boolean;
  /** Alleen samen met approved: false; voor modelfoto's. */
  rejected?: boolean;
  /** Hoofdfoto van het artikel (pakbonnen, lijsten). */
  makePrimary?: boolean;
  /** Hoofdfoto van de kleur; de hoofdfoto van het artikel blijft staan. */
  makeColorPrimary?: boolean;
};

class ApiError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function asString(value: unknown) {
  return String(value ?? "").trim();
}

function errorResponse(error: unknown) {
  if (error instanceof ApiError) {
    return NextResponse.json(
      { error: error.message },
      { status: error.status },
    );
  }

  return NextResponse.json(
    {
      error:
        error instanceof Error
          ? error.message
          : "De goedkeuringsstatus kon niet worden aangepast.",
    },
    { status: 500 },
  );
}

async function getApiContext(): Promise<ApiContext> {
  const supabase = await createClient();

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    throw new ApiError(
      "Je sessie is verlopen. Log opnieuw in.",
      401,
    );
  }

  const { data: memberships, error: membershipError } =
    await supabase
      .from("organization_members")
      .select("organization_id")
      .eq("user_id", user.id)
      .eq("active", true);

  if (membershipError) {
    throw new ApiError(membershipError.message, 500);
  }

  const organizationIds = (memberships ?? [])
    .map((membership) =>
      asString(membership.organization_id),
    )
    .filter(Boolean);

  if (organizationIds.length === 0) {
    throw new ApiError(
      "Er is geen actieve organisatie gekoppeld.",
      403,
    );
  }

  const { data: preference } = await supabase
    .from("user_preferences")
    .select("active_organization_id")
    .eq("user_id", user.id)
    .maybeSingle();

  const preferredOrganizationId = asString(
    preference?.active_organization_id,
  );

  return {
    supabase,
    userId: user.id,
    organizationId: organizationIds.includes(
      preferredOrganizationId,
    )
      ? preferredOrganizationId
      : organizationIds[0],
  };
}

/**
 * Plaats voor een extra packshot: achter de packshots die er al staan en
 * voor de modelfoto's (volgorde 10).
 */
async function nextPackshotSortOrder(
  supabase: Awaited<ReturnType<typeof createClient>>,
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

  if (error) throw new ApiError(error.message, 500);

  return Math.min(9, Number(data?.[0]?.sort_order ?? 0) + 1);
}

async function syncPackshotToMediaCenter({
  supabase,
  organizationId,
  userId,
  job,
  articlePrimary,
  colorPrimary,
}: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  organizationId: string;
  userId: string;
  job: Record<string, unknown>;
  /** Hoofdfoto van het artikel. */
  articlePrimary: boolean;
  /** Hoofdfoto van de kleur. Beide false: een extra foto bij het artikel. */
  colorPrimary: boolean;
}) {
  const color = currentPhotoColor(job.color_id, job.color_name, []);
  const hasColor = photoColorKey(color) !== "";
  const jobId = asString(job.id);
  const articleId = asString(job.article_id);
  const resultPath = asString(job.result_path);

  if (!jobId || !articleId || !resultPath) {
    throw new ApiError(
      "De AI-afbeelding mist gegevens voor de artikelkoppeling.",
      500,
    );
  }

  const { data: existingAsset, error: existingError } =
    await supabase
      .from("media_assets")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("ai_job_id", jobId)
      .maybeSingle();

  if (existingError) {
    throw new ApiError(existingError.message, 500);
  }

  let assetId = existingAsset?.id
    ? asString(existingAsset.id)
    : "";

  if (!assetId) {
    const created = await createAndLinkMediaAsset(
      {
        supabase,
        organizationId,
        userId,
        input: {
          name: `${asString(job.article_code)}-packshot-v${Number(
            job.version_number ?? 1,
          )}.png`,
          description: `AI-packshot voor ${asString(
            job.article_name,
          )}`,
          kind: "IMAGE",
          category: "PACKSHOT",
          origin: "AI",
          storageBucket:
            asString(job.result_bucket) || "ai-studio",
          storagePath: resultPath,
          mimeType: "image/png",
          fileSize: 0,
          versionNumber: Number(
            job.version_number ?? 1,
          ),
          aiProvider: asString(job.provider) || null,
          aiModel: asString(job.model) || null,
          aiPrompt:
            asString(job.generation_prompt) || null,
          aiJobId: jobId,
        },
      },
      {
        entityType: "PRODUCT",
        entityId: articleId,
        role: "PACKSHOT",
        isPrimary: articlePrimary,
        sortOrder: articlePrimary
          ? 0
          : colorPrimary
            ? 5
            : await nextPackshotSortOrder(supabase, organizationId, articleId),
        ...(hasColor ? { color, isColorPrimary: colorPrimary } : {}),
      },
    );

    assetId = created.asset.id;
  } else {
    const { data: currentLink, error: linkError } = await supabase
      .from("media_asset_links")
      .select("is_primary, sort_order")
      .eq("organization_id", organizationId)
      .eq("asset_id", assetId)
      .eq("entity_type", "PRODUCT")
      .eq("entity_id", articleId)
      .eq("role", "PACKSHOT")
      .maybeSingle();

    if (linkError) {
      throw new ApiError(linkError.message, 500);
    }

    await createMediaAssetLink({
      supabase,
      organizationId,
      input: {
        assetId,
        entityType: "PRODUCT",
        entityId: articleId,
        role: "PACKSHOT",
        // Is dit al de hoofdfoto van het artikel, dan blijft dat zo.
        isPrimary: articlePrimary || Boolean(currentLink?.is_primary),
        sortOrder: articlePrimary
          ? 0
          : currentLink
            ? Number(currentLink.sort_order ?? 0)
            : colorPrimary
              ? 5
              : await nextPackshotSortOrder(supabase, organizationId, articleId),
        ...(hasColor ? { color, isColorPrimary: colorPrimary } : {}),
      },
    });
  }

  const now = new Date().toISOString();

  const { error: assetUpdateError } = await supabase
    .from("media_assets")
    .update({
      status: "APPROVED",
      ...(articlePrimary ? { is_primary: true } : {}),
      approved_by: userId,
      approved_at: now,
      updated_at: now,
    })
    .eq("organization_id", organizationId)
    .eq("id", assetId);

  if (assetUpdateError) {
    throw new ApiError(assetUpdateError.message, 500);
  }

  return assetId;
}

/**
 * Een goedgekeurde modelfoto komt in het Media Center van élk artikel uit
 * de outfit (rol MODEL, geen hoofdafbeelding).
 */
async function syncModelShotToMediaCenter({
  supabase,
  organizationId,
  userId,
  job,
}: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  organizationId: string;
  userId: string;
  job: Record<string, unknown>;
}) {
  const jobId = asString(job.id);
  const resultPath = asString(job.result_path);
  const outfit = parseOutfitArticles(job.outfit_articles);
  const linkColor = (articleId: string) => {
    const article = outfit.find((item) => item.id === articleId);
    return article
      ? { id: article.colorId ?? "", name: article.colorName ?? "" }
      : NO_COLOR;
  };
  const articleIds = outfit.length
    ? outfit.map((article) => article.id)
    : [asString(job.article_id)].filter(Boolean);

  if (!jobId || !resultPath || articleIds.length === 0) {
    throw new ApiError(
      "De modelfoto mist gegevens voor de artikelkoppeling.",
      500,
    );
  }

  const { data: existingAsset, error: existingError } =
    await supabase
      .from("media_assets")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("ai_job_id", jobId)
      .maybeSingle();

  if (existingError) {
    throw new ApiError(existingError.message, 500);
  }

  let assetId = asString(existingAsset?.id);
  const pose = poseLabel(asString(job.pose)).toLocaleLowerCase("nl-NL");
  const codes = outfit.map((article) => article.code).join("+") ||
    asString(job.article_code);

  if (!assetId) {
    const created = await createAndLinkMediaAsset(
      {
        supabase,
        organizationId,
        userId,
        input: {
          name: `${codes}-model-${pose || "foto"}-v${Number(
            job.version_number ?? 1,
          )}.png`,
          description: `AI-modelfoto (${pose || "pose onbekend"}, ${asString(
            job.preset_name,
          )}) van ${outfit
            .map((article) => article.name)
            .join(" + ") || asString(job.article_name)}`,
          kind: "IMAGE",
          category: "MODEL",
          origin: "AI",
          storageBucket:
            asString(job.result_bucket) || "ai-studio",
          storagePath: resultPath,
          mimeType: "image/png",
          fileSize: 0,
          versionNumber: Number(job.version_number ?? 1),
          aiProvider: asString(job.provider) || null,
          aiModel: asString(job.model) || null,
          aiPrompt: asString(job.generation_prompt) || null,
          aiJobId: jobId,
        },
      },
      {
        entityType: "PRODUCT",
        entityId: articleIds[0],
        role: "MODEL",
        isPrimary: false,
        sortOrder: 10,
        color: linkColor(articleIds[0]),
      },
    );
    assetId = created.asset.id;
  }

  for (const articleId of articleIds) {
    await createMediaAssetLink({
      supabase,
      organizationId,
      input: {
        assetId,
        entityType: "PRODUCT",
        entityId: articleId,
        role: "MODEL",
        isPrimary: false,
        sortOrder: 10,
        color: linkColor(articleId),
      },
    });
  }

  const now = new Date().toISOString();
  const { error: assetUpdateError } = await supabase
    .from("media_assets")
    .update({
      status: "APPROVED",
      approved_by: userId,
      approved_at: now,
      updated_at: now,
    })
    .eq("organization_id", organizationId)
    .eq("id", assetId);

  if (assetUpdateError) {
    throw new ApiError(assetUpdateError.message, 500);
  }

  return assetId;
}

/**
 * Bij intrekken gaat een packshot weer van het artikel af. Is hij daar de
 * hoofdafbeelding, dan blijft hij staan tot er een andere is gekozen.
 */
async function removePackshotFromMediaCenter(
  supabase: Awaited<ReturnType<typeof createClient>>,
  organizationId: string,
  jobId: string,
) {
  const { data: assets, error } = await supabase
    .from("media_assets")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("ai_job_id", jobId);
  if (error) throw new ApiError(error.message, 500);

  const assetIds = (assets ?? []).map((asset) => asString(asset.id));
  if (assetIds.length === 0) return false;

  const { data: primaryLinks, error: primaryError } = await supabase
    .from("media_asset_links")
    .select("id")
    .eq("organization_id", organizationId)
    .in("asset_id", assetIds)
    .eq("is_primary", true)
    .limit(1);
  if (primaryError) throw new ApiError(primaryError.message, 500);
  if (primaryLinks && primaryLinks.length > 0) return true;

  await removeJobAssetsFromMediaCenter(supabase, organizationId, jobId);
  return false;
}

/** Bij intrekken verdwijnt de modelfoto weer uit het Media Center van de artikelen. */
async function removeJobAssetsFromMediaCenter(
  supabase: Awaited<ReturnType<typeof createClient>>,
  organizationId: string,
  jobId: string,
) {
  const { data: assets, error } = await supabase
    .from("media_assets")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("ai_job_id", jobId);

  if (error) throw new ApiError(error.message, 500);

  const assetIds = (assets ?? []).map((asset) => asString(asset.id));
  if (assetIds.length === 0) return;

  const { error: linkError } = await supabase
    .from("media_asset_links")
    .delete()
    .eq("organization_id", organizationId)
    .in("asset_id", assetIds);

  if (linkError) throw new ApiError(linkError.message, 500);

  await supabase
    .from("media_assets")
    .update({
      status: "CONCEPT",
      approved_by: null,
      approved_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq("organization_id", organizationId)
    .in("id", assetIds);
}

async function clearColorPrimaryLinks(
  supabase: Awaited<ReturnType<typeof createClient>>,
  organizationId: string,
  jobId: string,
) {
  const { data: assets, error } = await supabase
    .from("media_assets")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("ai_job_id", jobId);
  if (error) throw new ApiError(error.message, 500);
  if (!assets || assets.length === 0) return;

  const { error: linkError } = await supabase
    .from("media_asset_links")
    .update({ is_color_primary: false, updated_at: new Date().toISOString() })
    .eq("organization_id", organizationId)
    .in(
      "asset_id",
      assets.map((asset) => asset.id),
    );
  if (linkError && !isMissingPhotoColorSchema(linkError.message)) {
    throw new ApiError(linkError.message, 500);
  }
}

export async function PATCH(
  request: Request,
  context: {
    params: Promise<{
      id: string;
    }>;
  },
) {
  try {
    const { id } = await context.params;
    const jobId = asString(id);

    if (!jobId) {
      throw new ApiError("Ongeldige AI Studio-asset.");
    }

    const body = (await request
      .json()
      .catch(() => null)) as ApprovalRequest | null;

    if (!body || typeof body.approved !== "boolean") {
      throw new ApiError(
        "Geef aan of de asset moet worden goedgekeurd.",
      );
    }

    const {
      supabase,
      organizationId,
      userId,
    } = await getApiContext();

    const { data: job, error: jobError } =
      await supabase
        .from("ai_studio_jobs")
        .select("*")
        .eq("organization_id", organizationId)
        .eq("id", jobId)
        .maybeSingle();

    if (jobError) {
      throw new ApiError(jobError.message, 500);
    }

    if (!job) {
      throw new ApiError(
        "De AI Studio-asset is niet gevonden.",
        404,
      );
    }

    const asset = job as unknown as {
      id: string;
      article_id: string | null;
      article_code: string | null;
      article_name: string | null;
      job_type: string;
      status: string;
      result_path: string | null;
      version_number: number;
      asset_status: string;
      is_primary: boolean;
      color_key?: string | null;
      is_color_primary?: boolean;
    };

    if (body.approved) {
      if (
        asset.status !== "COMPLETED" ||
        !asset.result_path
      ) {
        throw new ApiError(
          "Alleen een voltooide AI-afbeelding kan worden goedgekeurd.",
        );
      }

      const isModelShot = asset.job_type === "MODEL_SHOT";
      // Een modelfoto is nooit de hoofdafbeelding (die blijft de packshot).
      const makePrimary =
        body.makePrimary === true && !isModelShot;
      const colorKey = asString(asset.color_key);

      if (body.makeColorPrimary === true && !makePrimary) {
        if (isModelShot) {
          throw new ApiError(
            "Alleen een packshot kan de hoofdfoto van een kleur zijn.",
          );
        }
        if (asset.color_key === undefined) {
          throw new ApiError(PHOTO_COLOR_MIGRATION_MESSAGE, 503);
        }
        if (!colorKey) {
          throw new ApiError("Vul eerst de kleur van deze foto in.");
        }
      }

      // De hoofdfoto van het artikel is ook die van zijn eigen kleur.
      const makeColorPrimary =
        !isModelShot &&
        Boolean(colorKey) &&
        (makePrimary || body.makeColorPrimary === true);

      if (makeColorPrimary && asset.article_id) {
        const { error: clearColorError } = await supabase
          .from("ai_studio_jobs")
          .update({
            is_color_primary: false,
            updated_at: new Date().toISOString(),
          })
          .eq("organization_id", organizationId)
          .eq("article_id", asset.article_id)
          .eq("job_type", asset.job_type)
          .eq("color_key", colorKey)
          .neq("id", jobId);

        if (clearColorError) {
          throw new ApiError(clearColorError.message, 500);
        }
      }

      if (makePrimary && asset.article_id) {
        const { error: clearPrimaryError } =
          await supabase
            .from("ai_studio_jobs")
            .update({
              is_primary: false,
              updated_at: new Date().toISOString(),
            })
            .eq("organization_id", organizationId)
            .eq("article_id", asset.article_id)
            .eq("job_type", asset.job_type)
            .neq("id", jobId);

        if (clearPrimaryError) {
          throw new ApiError(
            clearPrimaryError.message,
            500,
          );
        }
      }

      const approvedAt = new Date().toISOString();

      const { data: updatedJob, error: updateError } =
        await supabase
          .from("ai_studio_jobs")
          .update({
            asset_status: "APPROVED",
            approved_at: approvedAt,
            approved_by: userId,
            // Alleen de kleur kiezen of de foto toevoegen verandert de
            // hoofdfoto van het artikel niet.
            is_primary: makePrimary || asset.is_primary,
            ...(makeColorPrimary ? { is_color_primary: true } : {}),
            updated_at: approvedAt,
          })
          .eq("organization_id", organizationId)
          .eq("id", jobId)
          .select("*")
          .single();

      if (updateError || !updatedJob) {
        throw new ApiError(
          updateError?.message ??
            "De asset kon niet worden goedgekeurd.",
          500,
        );
      }

      let mediaAssetId: string | null = null;

      if (isModelShot) {
        mediaAssetId = await syncModelShotToMediaCenter({
          supabase,
          organizationId,
          userId,
          job: updatedJob as unknown as Record<string, unknown>,
        });
      } else {
        mediaAssetId = await syncPackshotToMediaCenter({
          supabase,
          organizationId,
          userId,
          job: updatedJob as unknown as Record<string, unknown>,
          articlePrimary: makePrimary,
          // Toevoegen haalt een eerder gekozen hoofdfoto van de kleur niet weg.
          colorPrimary: Boolean(updatedJob.is_color_primary),
        });
      }

      return NextResponse.json({
        mediaAssetId,
        id: updatedJob.id,
        articleId: updatedJob.article_id,
        articleCode: updatedJob.article_code,
        articleName: updatedJob.article_name,
        type: updatedJob.job_type,
        versionNumber: updatedJob.version_number,
        assetStatus: updatedJob.asset_status,
        isPrimary: updatedJob.is_primary,
        isColorPrimary: Boolean(updatedJob.is_color_primary),
        approvedAt: updatedJob.approved_at,
      });
    }

    const rejected = body.rejected === true;

    if (rejected && asset.job_type !== "MODEL_SHOT") {
      throw new ApiError("Alleen modelfoto's kunnen worden afgekeurd.");
    }

    if (asset.job_type === "MODEL_SHOT") {
      await removeJobAssetsFromMediaCenter(
        supabase,
        organizationId,
        jobId,
      );
    }

    // Een ingetrokken foto mag niet de hoofdfoto van zijn kleur blijven.
    if (asset.is_color_primary) {
      await clearColorPrimaryLinks(supabase, organizationId, jobId);
    }

    const keptOnProduct =
      asset.job_type === "MODEL_SHOT"
        ? false
        : await removePackshotFromMediaCenter(supabase, organizationId, jobId);

    const updatedAt = new Date().toISOString();

    const { data: updatedJob, error: updateError } =
      await supabase
        .from("ai_studio_jobs")
        .update({
          asset_status: rejected ? "REJECTED" : "CONCEPT",
          approved_at: null,
          approved_by: null,
          is_primary: false,
          ...(asset.is_color_primary ? { is_color_primary: false } : {}),
          updated_at: updatedAt,
        })
        .eq("organization_id", organizationId)
        .eq("id", jobId)
        .select("*")
        .single();

    // 23514: de database kent de status "afgekeurd" nog niet.
    if (rejected && updateError?.code === "23514") {
      throw new ApiError(
        "Afkeuren werkt pas na de databasewijziging 202612230002_ai_studio_rejected_photos.sql. Voer die uit in de Supabase SQL Editor.",
        503,
      );
    }

    if (updateError || !updatedJob) {
      throw new ApiError(
        updateError?.message ??
          "De goedkeuring kon niet worden ingetrokken.",
        500,
      );
    }

    return NextResponse.json({
      id: updatedJob.id,
      articleId: updatedJob.article_id,
      articleCode: updatedJob.article_code,
      articleName: updatedJob.article_name,
      type: updatedJob.job_type,
      versionNumber: updatedJob.version_number,
      assetStatus: updatedJob.asset_status,
      isPrimary: updatedJob.is_primary,
      isColorPrimary: Boolean(updatedJob.is_color_primary),
      approvedAt: updatedJob.approved_at,
      keptOnProduct,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
