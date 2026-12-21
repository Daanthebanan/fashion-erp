import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 180;

const AI_STUDIO_BUCKET = "ai-studio";
const OPENAI_IMAGE_ENDPOINT =
  "https://api.openai.com/v1/images/edits";

type DatabaseRow = Record<string, unknown>;

type ApiContext = {
  supabase: Awaited<ReturnType<typeof createClient>>;
  organizationId: string;
};

type PreparedSource = {
  bytes: Buffer;
  fileName: string;
  mimeType: string;
  processedPath: string | null;
  converted: boolean;
};

type OpenAiImageResponse = {
  data?: Array<{
    b64_json?: string;
  }>;
  error?: {
    message?: string;
  };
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
      : "De packshot kon niet worden gegenereerd.";

  return NextResponse.json(
    { error: message },
    { status: 500 },
  );
}

function asString(value: unknown) {
  return String(value ?? "").trim();
}

function isHeicMimeType(mimeType: string) {
  return (
    mimeType === "image/heic" ||
    mimeType === "image/heif"
  );
}

function isTransparentPreset(presetName: string) {
  return presetName
    .toLocaleLowerCase("nl-NL")
    .includes("transparant");
}

function createPrompt(
  presetName: string,
  articleCode: string,
  articleName: string,
  instructions: string,
) {
  const transparent = isTransparentPreset(presetName);
  const lightShadow = presetName
    .toLocaleLowerCase("nl-NL")
    .includes("schaduw");

  const backgroundInstruction = transparent
    ? lightShadow
      ? [
          "Output the garment isolated on a fully transparent background.",
          "Add only a very subtle natural studio contact shadow beneath the garment.",
          "The rest of the canvas must remain transparent.",
        ].join(" ")
      : [
          "Output the garment isolated on a fully transparent background.",
          "Do not add a floor, wall, gradient, props, border or surrounding objects.",
        ].join(" ")
    : [
        "Place the garment on a clean pure white ecommerce studio background.",
        "Use only a subtle and realistic contact shadow.",
      ].join(" ");

  return [
    "Create a premium photorealistic ecommerce product packshot from the supplied source photo.",
    `The product is article ${articleCode}, ${articleName}.`,
    "Preserve the exact identity of the original garment.",
    "Preserve exact color, material, fabric texture, knit pattern, stitching, seams, ribbing, cuffs, collar, buttons, zippers, pockets, labels, logos and prints.",
    "Preserve the real cut, proportions, sleeve length, body length and silhouette.",
    "Do not redesign, restyle, simplify, embellish or invent product details.",
    "Remove the original background, mannequin, body form, hands, hangers, clips, supports, furniture and unrelated objects.",
    "Present one garment only, centered, upright and neatly arranged.",
    "Preserve the exact viewpoint and product side shown in the supplied source photo.",
    "If the source shows the back, generate the back. If it shows the front, generate the front. If it shows a side or detail view, preserve that same view.",
    "Never turn a back view into a front view and never invent product details that are not visible in the source.",
    "Correct only minor perspective distortion, uneven lighting and accidental wrinkles.",
    "Retain natural fabric depth and construction.",
    "Use balanced professional studio lighting with accurate color reproduction.",
    "Do not include text, measurements, watermarks, decorative graphics or packaging.",
    backgroundInstruction,
    instructions
      ? `Additional user instruction: ${instructions}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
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
    organizationId: organizationIds.includes(
      preferredOrganizationId,
    )
      ? preferredOrganizationId
      : organizationIds[0],
  };
}

async function createSignedUrl(
  supabase: ApiContext["supabase"],
  path: string | null,
) {
  if (!path) {
    return null;
  }

  const { data, error } = await supabase.storage
    .from(AI_STUDIO_BUCKET)
    .createSignedUrl(path, 60 * 60);

  return error ? null : data.signedUrl;
}

async function markJobFailed(
  supabase: ApiContext["supabase"],
  organizationId: string,
  jobId: string,
  message: string,
) {
  await supabase
    .from("ai_studio_jobs")
    .update({
      status: "FAILED",
      error_message: message.slice(0, 2000),
      updated_at: new Date().toISOString(),
    })
    .eq("organization_id", organizationId)
    .eq("id", jobId);
}

async function prepareSourceImage(
  supabase: ApiContext["supabase"],
  organizationId: string,
  jobId: string,
  row: DatabaseRow,
): Promise<PreparedSource> {
  const sourcePath = asString(row.source_path);
  const sourceMimeType =
    asString(row.source_mime_type) || "image/png";

  if (!sourcePath) {
    throw new ApiError(
      "Bij deze AI Studio-job ontbreekt een bronfoto.",
    );
  }

  const { data: sourceBlob, error: downloadError } =
    await supabase.storage
      .from(AI_STUDIO_BUCKET)
      .download(sourcePath);

  if (downloadError || !sourceBlob) {
    throw new ApiError(
      `Bronfoto ophalen is mislukt: ${
        downloadError?.message ?? "onbekende fout"
      }`,
      500,
    );
  }

  const sourceBytes = Buffer.from(
    await sourceBlob.arrayBuffer(),
  );

  if (!isHeicMimeType(sourceMimeType)) {
    const supported = new Set([
      "image/jpeg",
      "image/png",
      "image/webp",
    ]);

    if (!supported.has(sourceMimeType)) {
      throw new ApiError(
        "Gebruik een JPG-, PNG-, WebP-, HEIC- of HEIF-afbeelding.",
      );
    }

    return {
      bytes: sourceBytes,
      fileName:
        asString(row.source_file_name) ||
        "source-image.png",
      mimeType: sourceMimeType,
      processedPath: null,
      converted: false,
    };
  }

  await supabase
    .from("ai_studio_jobs")
    .update({
      source_conversion_status: "PROCESSING",
      source_conversion_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq("organization_id", organizationId)
    .eq("id", jobId);

  try {
    const imported = await import("heic-convert");
    const heicConvert = imported.default;

    const convertedArrayBuffer = await heicConvert({
      buffer: sourceBytes,
      format: "JPEG",
      quality: 0.92,
    });

    const convertedBytes = Buffer.from(
      convertedArrayBuffer,
    );

    if (convertedBytes.length === 0) {
      throw new Error(
        "De geconverteerde afbeelding is leeg.",
      );
    }

    const processedPath = [
      organizationId,
      "processed-sources",
      jobId,
      "source.jpg",
    ].join("/");

    const { error: uploadError } =
      await supabase.storage
        .from(AI_STUDIO_BUCKET)
        .upload(processedPath, convertedBytes, {
          contentType: "image/jpeg",
          upsert: true,
        });

    if (uploadError) {
      throw new Error(uploadError.message);
    }

    await supabase
      .from("ai_studio_jobs")
      .update({
        processed_source_bucket: AI_STUDIO_BUCKET,
        processed_source_path: processedPath,
        processed_source_mime_type: "image/jpeg",
        processed_source_file_size:
          convertedBytes.length,
        source_conversion_status: "COMPLETED",
        source_conversion_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("organization_id", organizationId)
      .eq("id", jobId);

    return {
      bytes: convertedBytes,
      fileName: "source.jpg",
      mimeType: "image/jpeg",
      processedPath,
      converted: true,
    };
  } catch (conversionError) {
    const message =
      conversionError instanceof Error
        ? conversionError.message
        : "HEIC-conversie is mislukt.";

    await supabase
      .from("ai_studio_jobs")
      .update({
        source_conversion_status: "FAILED",
        source_conversion_error: message.slice(0, 2000),
        updated_at: new Date().toISOString(),
      })
      .eq("organization_id", organizationId)
      .eq("id", jobId);

    throw new ApiError(
      `De iPhone-foto kon niet worden verwerkt: ${message}`,
      500,
    );
  }
}

export async function POST(
  _request: Request,
  context: {
    params: Promise<{
      id: string;
    }>;
  },
) {
  let jobId = "";
  let organizationId = "";

  try {
    const params = await context.params;
    jobId = asString(params.id);

    if (!jobId) {
      throw new ApiError("Ongeldige AI Studio-job.");
    }

    const apiKey = process.env.OPENAI_API_KEY?.trim();

    if (!apiKey) {
      throw new ApiError(
        "OPENAI_API_KEY ontbreekt in de omgevingsvariabelen.",
        503,
      );
    }

    const apiContext = await getApiContext();
    const { supabase } = apiContext;
    organizationId = apiContext.organizationId;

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
        "De AI Studio-job is niet gevonden.",
        404,
      );
    }

    const row = job as unknown as DatabaseRow;

    const presetName =
      asString(row.preset_name) ||
      "Transparante achtergrond";

    const articleCode = asString(row.article_code);
    const articleName = asString(row.article_name);
    const instructions = asString(row.instructions);

    const model =
      process.env.OPENAI_IMAGE_MODEL?.trim() ||
      // gpt-image-1.5 is door OpenAI uitgefaseerd (december 2026). Dit
      // model ondersteunt een transparante achtergrond; getest op 21-12-2026.
      "gpt-image-2.6-sunburst";

    const transparent =
      isTransparentPreset(presetName);

    const prompt = createPrompt(
      presetName,
      articleCode,
      articleName,
      instructions,
    );

    const startedAt = new Date().toISOString();

    const { error: processingError } =
      await supabase
        .from("ai_studio_jobs")
        .update({
          status: "PROCESSING",
          provider: "openai",
          model,
          generation_prompt: prompt,
          generation_started_at: startedAt,
          completed_at: null,
          error_message: null,
          updated_at: startedAt,
        })
        .eq("organization_id", organizationId)
        .eq("id", jobId);

    if (processingError) {
      throw new ApiError(
        processingError.message,
        500,
      );
    }

    const preparedSource = await prepareSourceImage(
      supabase,
      organizationId,
      jobId,
      row,
    );

    const imageArrayBuffer =
      preparedSource.bytes.buffer.slice(
        preparedSource.bytes.byteOffset,
        preparedSource.bytes.byteOffset +
          preparedSource.bytes.byteLength,
      ) as ArrayBuffer;

    const openAiForm = new FormData();
    openAiForm.set("model", model);
    openAiForm.append(
      "image[]",
      new File(
        [imageArrayBuffer],
        preparedSource.fileName,
        {
          type: preparedSource.mimeType,
        },
      ),
    );
    openAiForm.set("prompt", prompt);
    openAiForm.set("size", "1024x1024");
    openAiForm.set("quality", "medium");
    openAiForm.set("output_format", "png");
    openAiForm.set(
      "background",
      transparent ? "transparent" : "opaque",
    );
    // Alleen de oudere gpt-image-1-modellen kennen input_fidelity.
    if (model.startsWith("gpt-image-1")) {
      openAiForm.set("input_fidelity", "high");
    }

    const sendToOpenAi = () =>
      fetch(OPENAI_IMAGE_ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        body: openAiForm,
        signal: AbortSignal.timeout(170_000),
      });

    let openAiResponse = await sendToOpenAi();

    // Nieuwere beeldmodellen kennen niet altijd elke optie. Weigert OpenAI
    // een optie, probeer het dan één keer opnieuw zonder die optie.
    for (let attempt = 0; attempt < 2 && openAiResponse.status === 400; attempt += 1) {
      const firstError = (await openAiResponse
        .clone()
        .json()
        .catch(() => null)) as OpenAiImageResponse | null;
      const message = firstError?.error?.message ?? "";
      const optional = ["input_fidelity", "quality"].filter(
        (name) => message.includes(name) && openAiForm.has(name),
      );
      if (optional.length === 0) break;
      for (const name of optional) openAiForm.delete(name);
      openAiResponse = await sendToOpenAi();
    }

    const requestId =
      openAiResponse.headers.get("x-request-id");

    const openAiBody = (await openAiResponse
      .json()
      .catch(() => null)) as
      | OpenAiImageResponse
      | null;

    if (!openAiResponse.ok) {
      const apiMessage =
        openAiBody?.error?.message ||
        "OpenAI kon de afbeelding niet genereren.";

      throw new ApiError(
        requestId
          ? `${apiMessage} Request-ID: ${requestId}`
          : apiMessage,
        openAiResponse.status,
      );
    }

    const imageBase64 =
      openAiBody?.data?.[0]?.b64_json;

    if (!imageBase64) {
      throw new ApiError(
        "OpenAI heeft geen afbeeldingsresultaat teruggestuurd.",
        502,
      );
    }

    const imageBuffer = Buffer.from(
      imageBase64,
      "base64",
    );

    const resultPath = [
      organizationId,
      "results",
      jobId,
      `packshot-${Date.now()}.png`,
    ].join("/");

    const { error: resultUploadError } =
      await supabase.storage
        .from(AI_STUDIO_BUCKET)
        .upload(resultPath, imageBuffer, {
          contentType: "image/png",
          upsert: false,
        });

    if (resultUploadError) {
      throw new ApiError(
        `Het AI-resultaat kon niet worden opgeslagen: ${resultUploadError.message}`,
        500,
      );
    }

    const completedAt = new Date().toISOString();

    const { data: completedJob, error: updateError } =
      await supabase
        .from("ai_studio_jobs")
        .update({
          status: "COMPLETED",
          result_bucket: AI_STUDIO_BUCKET,
          result_path: resultPath,
          provider: "openai",
          model,
          completed_at: completedAt,
          error_message: null,
          updated_at: completedAt,
        })
        .eq("organization_id", organizationId)
        .eq("id", jobId)
        .select("*")
        .single();

    if (updateError || !completedJob) {
      throw new ApiError(
        updateError?.message ||
          "De voltooide AI-job kon niet worden bijgewerkt.",
        500,
      );
    }

    const sourceUrl = await createSignedUrl(
      supabase,
      asString(completedJob.source_path),
    );

    const processedSourceUrl = await createSignedUrl(
      supabase,
      asString(
        completedJob.processed_source_path,
      ),
    );

    const resultUrl = await createSignedUrl(
      supabase,
      resultPath,
    );

    return NextResponse.json({
      id: jobId,
      articleId: asString(completedJob.article_id),
      articleCode: asString(
        completedJob.article_code,
      ),
      articleName: asString(
        completedJob.article_name,
      ),
      status: asString(completedJob.status),
      presetName: asString(
        completedJob.preset_name,
      ),
      provider: asString(completedJob.provider),
      model: asString(completedJob.model),
      sourceUrl,
      processedSourceUrl,
      sourceConverted: preparedSource.converted,
      resultUrl,
      resultPath,
      completedAt,
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "De packshot kon niet worden gegenereerd.";

    if (jobId && organizationId) {
      try {
        const supabase = await createClient();

        await markJobFailed(
          supabase,
          organizationId,
          jobId,
          message,
        );
      } catch {
        // De oorspronkelijke fout blijft leidend.
      }
    }

    return errorResponse(error);
  }
}
