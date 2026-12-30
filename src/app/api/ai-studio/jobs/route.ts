import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  packshotSide,
  parseOutfitArticles,
} from "@/lib/ai-studio/model-studio";
import {
  currentPhotoColor,
  type PhotoColor,
} from "@/lib/ai-studio/photo-color";
import {
  PHOTO_COLOR_MIGRATION_MESSAGE,
  findArticleColor,
  isMissingPhotoColorSchema,
  loadArticleColors,
  loadMasterColors,
} from "@/lib/ai-studio/photo-color-server";
import {
  jobIdFromSourcePath,
  sourceImageProblem,
} from "@/lib/ai-studio/source-image";

import { normalizeHex, recolorPreset } from "@/lib/ai-studio/recolor";

const AI_STUDIO_BUCKET = "ai-studio";

type DatabaseRow = Record<string, unknown>;

type ApiContext = {
  supabase: Awaited<ReturnType<typeof createClient>>;
  organizationId: string;
  userId: string;
};

class ApiError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function errorResponse(error: unknown) {
  if (error instanceof ApiError) {
    return NextResponse.json(
      { error: error.message },
      { status: error.status },
    );
  }

  const message =
    error instanceof Error
      ? error.message
      : "De AI Studio-opdracht kon niet worden verwerkt.";

  return NextResponse.json(
    { error: message },
    { status: 500 },
  );
}

function asString(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function mapJob(
  row: DatabaseRow,
  sourceUrl: string | null,
  resultUrl: string | null = null,
  masterColors: PhotoColor[] = [],
  articleColors: Record<string, PhotoColor[]> = {},
) {
  const color = currentPhotoColor(row.color_id, row.color_name, masterColors);
  const outfitArticles = parseOutfitArticles(row.outfit_articles).map((article) => ({
    ...article,
    colorName: currentPhotoColor(article.colorId, article.colorName, masterColors).name,
  }));

  return {
    id: String(row.id ?? ""),
    organizationId: String(row.organization_id ?? ""),
    articleId: String(row.article_id ?? ""),
    articleCode: String(row.article_code ?? ""),
    articleName: String(row.article_name ?? ""),
    type: String(row.job_type ?? "PRODUCT_SHOT"),
    status: String(row.status ?? "CONCEPT"),
    presetName: String(row.preset_name ?? ""),
    instructions: String(row.instructions ?? ""),
    sourceFileName: String(row.source_file_name ?? ""),
    sourceMimeType: String(row.source_mime_type ?? ""),
    sourceFileSize: Number(row.source_file_size ?? 0),
    sourceUrl,
    resultUrl,
    resultPath: String(row.result_path ?? ""),
    provider: String(row.provider ?? ""),
    model: String(row.model ?? ""),
    errorMessage: String(row.error_message ?? ""),
    completedAt: String(row.completed_at ?? ""),
    versionNumber: Number(row.version_number ?? 1),
    assetStatus: String(row.asset_status ?? "CONCEPT"),
    isPrimary: Boolean(row.is_primary ?? false),
    approvedAt: String(row.approved_at ?? ""),
    createdAt: String(row.created_at ?? ""),
    updatedAt: String(row.updated_at ?? ""),
    modelId: String(row.model_id ?? ""),
    shootId: String(row.shoot_id ?? ""),
    pose: String(row.pose ?? ""),
    shootLocation: String(row.shoot_location ?? ""),
    outfitArticles,
    colorId: color.id,
    colorName: color.name,
    isColorPrimary: Boolean(row.is_color_primary ?? false),
    /** Keuzelijst per artikel op de foto. */
    articleColors: Object.fromEntries(
      [String(row.article_id ?? ""), ...outfitArticles.map((article) => article.id)]
        .filter((id) => articleColors[id])
        .map((id) => [id, articleColors[id]]),
    ),
    sourceJobIds: Array.isArray(row.source_job_ids)
      ? row.source_job_ids.map(String)
      : [],
  };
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
      String(membership.organization_id ?? ""),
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

  const preferredOrganizationId = String(
    preference?.active_organization_id ?? "",
  );

  const organizationId = organizationIds.includes(
    preferredOrganizationId,
  )
    ? preferredOrganizationId
    : organizationIds[0];

  return {
    supabase,
    organizationId,
    userId: user.id,
  };
}

async function createSignedSourceUrl(
  supabase: ApiContext["supabase"],
  sourcePath: string | null,
) {
  if (!sourcePath) {
    return null;
  }

  const { data, error } = await supabase.storage
    .from(AI_STUDIO_BUCKET)
    .createSignedUrl(sourcePath, 60 * 60);

  if (error) {
    return null;
  }

  return data.signedUrl;
}

/** Links voor veel bestanden in één keer; een ontbrekend bestand krijgt er geen. */
async function createSignedUrls(
  supabase: ApiContext["supabase"],
  paths: string[],
) {
  const unique = [...new Set(paths)];
  const urls = new Map<string, string>();
  const chunks: string[][] = [];
  for (let start = 0; start < unique.length; start += 500) {
    chunks.push(unique.slice(start, start + 500));
  }

  await Promise.all(
    chunks.map(async (chunk) => {
      const { data, error } = await supabase.storage
        .from(AI_STUDIO_BUCKET)
        .createSignedUrls(chunk, 60 * 60);
      if (error) throw new ApiError(error.message, 500);
      for (const item of data) {
        if (item.path && item.signedUrl && !item.error) {
          urls.set(item.path, item.signedUrl);
        }
      }
    }),
  );

  return urls;
}

export async function GET() {
  try {
    const { supabase, organizationId } =
      await getApiContext();

    const { data, error } = await supabase
      .from("ai_studio_jobs")
      .select("*")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false })
      .limit(1000);

    if (error) {
      throw new ApiError(error.message, 500);
    }

    const rows = (data ?? []) as unknown as DatabaseRow[];

    const [urls, { masterColors, articleColors }] = await Promise.all([
      createSignedUrls(
        supabase,
        rows
          .flatMap((row) => [asString(row.source_path), asString(row.result_path)])
          .filter(Boolean),
      ),
      loadMasterColors(supabase, organizationId).then(async (colors) => ({
        masterColors: colors,
        articleColors: await loadArticleColors(
          supabase,
          organizationId,
          rows.flatMap((row) => [
            String(row.article_id ?? ""),
            ...parseOutfitArticles(row.outfit_articles).map(
              (article) => article.id,
            ),
          ]),
          colors,
        ),
      })),
    ]);

    const jobs = rows.map((row) =>
      mapJob(
        row,
        urls.get(asString(row.source_path)) ?? null,
        urls.get(asString(row.result_path)) ?? null,
        masterColors,
        articleColors,
      ),
    );

    return NextResponse.json(jobs);
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * Legt een opdracht vast voor een bronfoto die de browser al in de opslag
 * heeft gezet (zie ./source-upload).
 */
export async function POST(request: Request) {
  // Pas gevuld zodra vaststaat dat dit pad bij een nieuwe upload hoort;
  // bij een fout wordt het bestand dan weer opgeruimd.
  let discardUpload: (() => Promise<unknown>) | null = null;

  try {
    const {
      supabase,
      organizationId,
      userId,
    } = await getApiContext();

    const body = (await request
      .json()
      .catch(() => null)) as Record<string, unknown> | null;

    if (!body) {
      throw new ApiError(
        "Ververs de pagina en probeer het opnieuw; Stitch is bijgewerkt.",
      );
    }

    const articleId = asString(body.articleId);
    const presetName =
      asString(body.presetName) ||
      "Transparante achtergrond";
    const instructions = asString(body.instructions);
    const side = packshotSide(asString(body.side));
    const sourcePath = asString(body.sourcePath);
    const jobId = jobIdFromSourcePath(sourcePath, organizationId);

    if (!jobId) {
      throw new ApiError("Selecteer eerst een bronfoto.");
    }

    const { data: existingJob, error: existingError } =
      await supabase
        .from("ai_studio_jobs")
        .select("id")
        .eq("id", jobId)
        .maybeSingle();

    if (existingError) {
      throw new ApiError(existingError.message, 500);
    }

    if (existingJob) {
      throw new ApiError("Deze bronfoto is al opgeslagen.", 409);
    }

    const bucket = supabase.storage.from(AI_STUDIO_BUCKET);
    discardUpload = () => bucket.remove([sourcePath]);

    // Grootte en type komen uit de opslag, niet uit de browser.
    const { data: stored, error: storedError } =
      await bucket.info(sourcePath);

    if (storedError || !stored) {
      throw new ApiError(
        "De bronfoto is niet aangekomen. Probeer het opnieuw.",
      );
    }

    const fileSize = Number(stored.size ?? 0);
    const mimeType = asString(stored.contentType);
    const problem = sourceImageProblem(fileSize, mimeType);

    if (problem) {
      throw new ApiError(problem);
    }

    if (!articleId) {
      throw new ApiError("Selecteer eerst een artikel.");
    }

    const { data: article, error: articleError } =
      await supabase
        .from("products")
        .select("id, product_code, name")
        .eq("organization_id", organizationId)
        .eq("id", articleId)
        .maybeSingle();

    if (articleError) {
      throw new ApiError(articleError.message, 500);
    }

    if (!article) {
      throw new ApiError(
        "Het geselecteerde artikel bestaat niet meer.",
        404,
      );
    }

    const colorName = asString(body.color);
    const color = colorName
      ? await findArticleColor(supabase, organizationId, articleId, colorName)
      : null;

    if (colorName && !color) {
      throw new ApiError(`${colorName} is geen kleur van dit artikel.`);
    }

    // Kleurvariant: de bronfoto is het kleurvoorbeeld uit de browser en
    // source_job_ids wijst naar de foto waar het van gemaakt is: een AI-packshot,
    // of een foto uit het Media Center (eigen upload).
    const originalId = asString(body.recolorJobId);
    const uploadId = asString(body.recolorAssetId);
    let recolor: {
      pose: string;
      preset_name: string;
      source_job_ids: string[];
    } | null = null;

    if (originalId) {
      const hex = normalizeHex(asString(body.recolorHex));
      if (!hex) throw new ApiError("Kies eerst een kleur.");

      const { data: original, error: originalError } = await supabase
        .from("ai_studio_jobs")
        .select("id, article_id, job_type, preset_name, pose, result_path")
        .eq("organization_id", organizationId)
        .eq("id", originalId)
        .maybeSingle();

      if (originalError) throw new ApiError(originalError.message, 500);
      if (
        !original?.result_path ||
        original.job_type !== "PRODUCT_SHOT" ||
        original.article_id !== article.id
      ) {
        throw new ApiError("De gekozen productfoto bestaat niet meer.", 404);
      }

      recolor = {
        pose: packshotSide(original.pose),
        preset_name: recolorPreset(hex, asString(original.preset_name)),
        source_job_ids: [String(original.id)],
      };
    } else if (uploadId) {
      const hex = normalizeHex(asString(body.recolorHex));
      if (!hex) throw new ApiError("Kies eerst een kleur.");

      const { data: link, error: linkError } = await supabase
        .from("media_asset_links")
        .select("asset_id")
        .eq("organization_id", organizationId)
        .eq("asset_id", uploadId)
        .eq("entity_type", "PRODUCT")
        .eq("entity_id", article.id)
        .eq("role", "PACKSHOT")
        .maybeSingle();

      if (linkError) throw new ApiError(linkError.message, 500);
      if (!link) {
        throw new ApiError("De gekozen productfoto bestaat niet meer.", 404);
      }

      recolor = {
        pose: side,
        preset_name: recolorPreset(hex, ""),
        source_job_ids: [uploadId],
      };
    }

    const now = new Date().toISOString();

    const { data: savedJob, error: jobError } =
      await supabase
        .from("ai_studio_jobs")
        .insert({
          id: jobId,
          organization_id: organizationId,
          article_id: article.id,
          article_code: article.product_code ?? "",
          article_name: article.name ?? "",
          job_type: "PRODUCT_SHOT",
          pose: side,
          ...(color
            ? { color_id: color.id || null, color_name: color.name }
            : {}),
          status: "CONCEPT",
          preset_name: presetName,
          instructions,
          source_bucket: AI_STUDIO_BUCKET,
          source_path: sourcePath,
          source_file_name:
            asString(body.sourceFileName).slice(0, 255) ||
            sourcePath.split("/").pop(),
          source_mime_type: mimeType,
          source_file_size: fileSize,
          ...(recolor ?? {}),
          created_by: userId,
          created_at: now,
          updated_at: now,
        })
        .select("*")
        .single();

    if (jobError || !savedJob) {
      // 23505: een gelijktijdig verzoek legde deze foto net vast.
      if (jobError?.code === "23505") {
        discardUpload = null;
        throw new ApiError("Deze bronfoto is al opgeslagen.", 409);
      }
      throw new ApiError(
        jobError && isMissingPhotoColorSchema(jobError.message)
          ? PHOTO_COLOR_MIGRATION_MESSAGE
          : (jobError?.message ??
            "De AI Studio-opdracht kon niet worden opgeslagen."),
        500,
      );
    }

    discardUpload = null;

    const sourceUrl = await createSignedSourceUrl(
      supabase,
      sourcePath,
    );

    return NextResponse.json(
      mapJob(
        savedJob as unknown as DatabaseRow,
        sourceUrl,
      ),
      { status: 201 },
    );
  } catch (error) {
    await discardUpload?.().catch(() => null);
    return errorResponse(error);
  }
}
