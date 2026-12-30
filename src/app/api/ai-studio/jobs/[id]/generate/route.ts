import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { correctGeneratedColor } from "@/lib/ai-studio/correct-color-server";
import { prepareUploadedOriginal } from "@/lib/ai-studio/upload-original-server";
import { recolorHexFromPreset } from "@/lib/ai-studio/recolor";
import { listModelPhotoPaths } from "@/lib/ai-studio/server";
import {
  MODEL_SHOT_LOCATIONS,
  MODEL_SHOT_POSES,
  modelExpression,
  modelPosePrompt,
  packshotSide,
  parseOutfitArticles,
  poseStyleFromPreset,
} from "@/lib/ai-studio/model-studio";

export const runtime = "nodejs";
export const maxDuration = 300;

const AI_STUDIO_BUCKET = "ai-studio";
// Voorzichtige bovengrens voor het aantal invoerbeelden per bewerking.
const MAX_INPUT_IMAGES = 16;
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
  usage?: {
    output_tokens?: number;
    input_tokens_details?: {
      text_tokens?: number;
      image_tokens?: number;
    };
  };
};

/**
 * Werkelijke kosten in dollars volgens het verbruik dat OpenAI teruggeeft.
 * Tarieven per miljoen tokens voor gpt-image-2.x (gecontroleerd 22-12-2026).
 */
function usageCost(model: string, usage: OpenAiImageResponse["usage"]) {
  if (!usage || !model.startsWith("gpt-image-2")) return null;

  return (
    ((usage.input_tokens_details?.text_tokens ?? 0) * 5 +
      (usage.input_tokens_details?.image_tokens ?? 0) * 8 +
      (usage.output_tokens ?? 0) * 30) /
    1_000_000
  );
}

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
    "Show everything of the garment that is visible in the source photo, from the very top (collar, neckline, straps or waistband) to the very bottom (hem), including both sleeves. Never crop the garment.",
    "Scale the garment to fit the canvas with clear empty space on all four sides, about 5% of the canvas; no part may touch or cross the edge. For a long garment make it smaller, do not shorten or squash it.",
    "Plain even light grey bands along the edges of the source photo are empty padding, not part of the garment or the scene. Ignore them.",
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

type ModelShotInput = {
  images: PreparedSource[];
  prompt: string;
};

/**
 * Kleurvariant van een bestaande packshot. Beeld 1 bepaalt het kledingstuk,
 * beeld 2 (het voorbeeld uit de browser) bepaalt alleen de kleur.
 */
async function prepareRecolor(
  supabase: ApiContext["supabase"],
  organizationId: string,
  jobId: string,
  row: DatabaseRow,
  hex: string,
  originalId: string,
): Promise<ModelShotInput> {
  const { data: original, error } = await supabase
    .from("ai_studio_jobs")
    .select("result_bucket, result_path")
    .eq("organization_id", organizationId)
    .eq("id", originalId)
    .maybeSingle();

  if (error) throw new ApiError(error.message, 500);

  // Geen AI-opdracht: dan is het een eigen upload uit het Media Center.
  let upload: { storage_bucket: unknown; storage_path: unknown } | null = null;
  if (!original) {
    const { data, error: uploadError } = await supabase
      .from("media_assets")
      .select("storage_bucket, storage_path")
      .eq("organization_id", organizationId)
      .eq("id", originalId)
      .maybeSingle();
    if (uploadError) throw new ApiError(uploadError.message, 500);
    upload = data;
  }

  const originalPath = asString(original?.result_path ?? upload?.storage_path);
  if (!originalPath) {
    throw new ApiError(
      "De productfoto van deze kleurvariant bestaat niet meer. Kies een andere foto.",
      404,
    );
  }

  const originalImage = await downloadImage(
    supabase,
    asString(original?.result_bucket ?? upload?.storage_bucket),
    originalPath,
    "original-packshot.png",
    "image/png",
  );
  if (upload) {
    originalImage.bytes = await prepareUploadedOriginal(originalImage.bytes);
    originalImage.mimeType = "image/png";
  }

  const instructions = asString(row.instructions);

  return {
    images: [
      originalImage,
      {
        ...(await prepareSourceImage(supabase, organizationId, jobId, row)),
        fileName: "color-preview.png",
      },
    ],
    prompt: [
      "Create a photorealistic ecommerce packshot of the same garment in a different fabric color.",
      `Image 1: the original packshot of article ${asString(row.article_code)}, ${asString(row.article_name)}. It defines the garment: copy its exact shape, silhouette, proportions, position, scale, viewpoint, folds, fabric texture, stitching, seams and every construction detail.`,
      `Image 2: a color preview of the same photo. It defines only the new fabric color. The main fabric must match it exactly: ${hex} (sRGB) in evenly lit areas, with natural darker folds and lighter highlights of that same color.`,
      "Do not shift the color towards the original one and do not make it warmer, cooler, more saturated or paler than image 2.",
      "Change only the color of the dyed fabric. Keep buttons, zippers, metal parts, contrasting trims and prints in the colors of image 1, even where image 2 tints them, unless the additional user instruction says otherwise. Sewing thread follows the new fabric color where it matched the original fabric.",
      "Copy the label from image 1 exactly: the same name, letters, position and colors. Never change, translate or invent label text.",
      "Do not redesign, restyle, simplify or embellish the garment. Do not add a body, mannequin, hanger, props, watermark or any text that is not on the garment.",
      isTransparentPreset(asString(row.preset_name))
        ? "Output the garment isolated on a fully transparent background with clean edges."
        : "Place the garment on a clean pure white ecommerce studio background.",
      "Show the complete garment with clear empty space on all four sides; never crop it.",
      instructions ? `Additional user instruction: ${instructions}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
  };
}

function createModelShotPrompt({
  row,
  model,
  packshots,
  hasPreviousVersion,
  modelPhotoCount,
}: {
  row: DatabaseRow;
  model: DatabaseRow | null;
  packshots: DatabaseRow[];
  hasPreviousVersion: boolean;
  modelPhotoCount: number;
}) {
  const outfit = parseOutfitArticles(row.outfit_articles);
  const pose = MODEL_SHOT_POSES.find(
    (item) => item.value === asString(row.pose),
  );
  const location = MODEL_SHOT_LOCATIONS.find(
    (item) => item.value === asString(row.shoot_location),
  );
  const instructions = asString(row.instructions);
  const modelName = asString(model?.name) || "the model";
  const modelDescription = asString(model?.description);

  let imageIndex = 1;
  const imageGuide: string[] = [];

  if (hasPreviousVersion) {
    imageGuide.push(
      `Image ${imageIndex}: the previous version of this fashion photo. Use it as the starting point and keep everything that the feedback below does not ask to change.`,
    );
    imageIndex += 1;
  }

  if (modelPhotoCount > 0) {
    imageGuide.push(
      `${
        modelPhotoCount === 1
          ? `Image ${imageIndex}: the reference photo of ${modelName}.`
          : `Images ${imageIndex} to ${imageIndex + modelPhotoCount - 1}: reference photos of one and the same person, ${modelName}, from different angles. Combine them to get the likeness right.`
      } Use exactly this same person: same face, facial features, hair colour and style, skin tone, age and body type. Only use these reference photos for the identity of the person, not for clothing, sunglasses, jewellery, background, pose or facial expression. Do not change the face shape, eyes, nose, mouth, jawline or proportions in any way; the person must be immediately recognisable.${
        hasPreviousVersion
          ? " If the face in the previous version differs from these reference photos, correct it to match them."
          : ""
      }`,
    );
    imageIndex += modelPhotoCount;
  }

  for (const packshot of packshots) {
    const side =
      packshotSide(packshot.pose) === "BACK" ? "BACK" : "FRONT";
    imageGuide.push(
      `Image ${imageIndex}: product packshot showing the ${side} of garment ${asString(packshot.article_code)} ${asString(packshot.article_name)}, which the model must wear.`,
    );
    imageIndex += 1;
  }

  return [
    "Create a premium photorealistic fashion photo for the ecommerce lookbook of the clothing brand Ophea.",
    ...imageGuide,
    outfit.length > 0
      ? `The outfit: ${outfit
          .map((article) => `${article.code} ${article.name}`)
          .join(", ")}.`
      : "",
    modelDescription
      ? `About the model ${modelName}: ${modelDescription}`
      : "",
    "Dress the model in exactly these garments, worn naturally together as one outfit.",
    "Preserve the exact identity of every garment: color, material, fabric texture, knit pattern, stitching, seams, collar, cuffs, buttons, zippers, pockets, labels, logos and prints, plus the real cut, fit, sleeve length and garment length.",
    "Do not redesign, restyle, simplify or embellish the garments and do not invent product details.",
    "If the outfit has no top or no bottom, add simple plain neutral basics that do not draw attention. Use simple neutral shoes that fit the outfit.",
    hasPreviousVersion
      ? "Keep the camera view and body pose of the previous version unless the feedback asks for something else."
      : modelPosePrompt(
          poseStyleFromPreset(asString(row.preset_name)),
          asString(row.shoot_location),
          asString(row.pose),
          asString(row.shoot_id) || asString(row.id),
        ),
    "Show the full body from head to feet, with the complete outfit clearly visible and in sharp focus.",
    hasPreviousVersion
      ? "Keep the facial expression of the previous version unless the feedback asks for something else."
      : pose?.value === "BACK"
        ? ""
        : `Facial expression: ${modelExpression(
            asString(row.shoot_id) || asString(row.id),
            asString(row.pose),
          )}. Do not copy the smile or expression from the reference photos. It must look like a real, unposed moment: relaxed face, fresh and rested, natural skin texture without a plastic look. Do not make the person look older, more tired or heavier than in the reference photos, and do not emphasize wrinkles or skin redness. No bracelets, watch or other eye-catching jewellery. An additional user instruction about the expression takes priority.`,
    location
      ? `Setting: ${location.prompt}`
      : "Setting: as described in the additional instruction below.",
    "Natural, flattering professional fashion photography lighting, realistic skin and fabric, accurate garment colors.",
    "Portrait orientation. No text, logos, watermarks, borders or collage; one single photo of one person.",
    instructions ? `Additional user instruction: ${instructions}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

async function downloadImage(
  supabase: ApiContext["supabase"],
  bucket: string,
  path: string,
  fileName: string,
  fallbackMimeType: string,
): Promise<PreparedSource> {
  const { data, error } = await supabase.storage
    .from(bucket || AI_STUDIO_BUCKET)
    .download(path);

  if (error || !data) {
    throw new ApiError(
      `Afbeelding ophalen is mislukt (${fileName}): ${
        error?.message ?? "onbekende fout"
      }`,
      500,
    );
  }

  const mimeType = data.type && data.type.startsWith("image/")
    ? data.type
    : fallbackMimeType;

  return {
    bytes: Buffer.from(await data.arrayBuffer()),
    fileName,
    mimeType,
    processedPath: null,
    converted: false,
  };
}

async function prepareModelShot(
  supabase: ApiContext["supabase"],
  organizationId: string,
  row: DatabaseRow,
): Promise<ModelShotInput> {
  const sourceJobIds = Array.isArray(row.source_job_ids)
    ? (row.source_job_ids as unknown[]).map(asString).filter(Boolean)
    : [];

  if (sourceJobIds.length === 0) {
    throw new ApiError(
      "Bij deze fotoshoot ontbreken de packshots van de outfit.",
    );
  }

  const { data: packshots, error: packshotError } = await supabase
    .from("ai_studio_jobs")
    .select(
      "id, article_code, article_name, pose, result_bucket, result_path",
    )
    .eq("organization_id", organizationId)
    .in("id", sourceJobIds);

  if (packshotError) {
    throw new ApiError(packshotError.message, 500);
  }

  const byId = new Map(
    (packshots ?? []).map((packshot) => [asString(packshot.id), packshot]),
  );

  const images: PreparedSource[] = [];

  // Bij een nieuwe versie na een review is de vorige modelfoto de bron.
  const previousPath = asString(row.source_path);
  if (previousPath) {
    images.push(
      await downloadImage(
        supabase,
        asString(row.source_bucket),
        previousPath,
        "previous-version.png",
        "image/png",
      ),
    );
  }

  const packshotImages: PreparedSource[] = [];
  const usedPackshots: DatabaseRow[] = [];
  for (const id of sourceJobIds) {
    const packshot = byId.get(id);
    const resultPath = asString(packshot?.result_path);
    if (!packshot || !resultPath) {
      throw new ApiError(
        "Een packshot van deze outfit bestaat niet meer.",
        404,
      );
    }
    packshotImages.push(
      await downloadImage(
        supabase,
        asString(packshot.result_bucket),
        resultPath,
        `packshot-${asString(packshot.article_code) || id}.png`,
        "image/png",
      ),
    );
    usedPackshots.push(packshot as DatabaseRow);
  }

  let model: DatabaseRow | null = null;
  const modelId = asString(row.model_id);
  if (modelId) {
    const { data } = await supabase
      .from("ai_studio_models")
      .select("name, description")
      .eq("organization_id", organizationId)
      .eq("id", modelId)
      .maybeSingle();
    model = (data as DatabaseRow | null) ?? null;
  }

  if (!model) {
    throw new ApiError(
      "Het model van deze fotoshoot bestaat niet meer. Start een nieuwe fotoshoot.",
    );
  }

  const photoPaths = (
    await listModelPhotoPaths(supabase, organizationId, modelId)
  ).slice(0, Math.max(1, MAX_INPUT_IMAGES - images.length - packshotImages.length));

  if (photoPaths.length === 0 && !asString(model.description)) {
    throw new ApiError(
      "Dit model heeft nog geen foto of omschrijving. Vul dat eerst aan in Model Studio.",
    );
  }

  images.push(
    ...(await Promise.all(
      photoPaths.map((path, index) =>
        downloadImage(
          supabase,
          AI_STUDIO_BUCKET,
          path,
          `model-reference-${index + 1}.${path.split(".").pop() ?? "jpg"}`,
          "image/jpeg",
        ),
      ),
    )),
    ...packshotImages,
  );

  return {
    images,
    prompt: createModelShotPrompt({
      row,
      model,
      packshots: usedPackshots,
      hasPreviousVersion: Boolean(previousPath),
      modelPhotoCount: photoPaths.length,
    }),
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

    const isModelShot =
      asString(row.job_type) === "MODEL_SHOT";

    const transparent =
      !isModelShot && isTransparentPreset(presetName);

    const modelShot = isModelShot
      ? await prepareModelShot(
          supabase,
          organizationId,
          row,
        )
      : null;

    // Een verbeterronde heeft geen source_job_ids: die gaat verder met de
    // al gekleurde foto, net als bij elke andere packshot.
    const recolorHex = recolorHexFromPreset(presetName);
    const originalId = Array.isArray(row.source_job_ids)
      ? asString(row.source_job_ids[0])
      : "";
    const recolor =
      !isModelShot && recolorHex && originalId
        ? await prepareRecolor(
            supabase,
            organizationId,
            jobId,
            row,
            recolorHex,
            originalId,
          )
        : null;

    const prompt =
      modelShot?.prompt ??
      recolor?.prompt ??
      createPrompt(
        presetName,
        articleCode,
        articleName,
        [
          asString(row.pose) === "BACK"
            ? "The source photo shows the BACK of the garment. Generate the back view."
            : "",
          instructions,
        ]
          .filter(Boolean)
          .join(" "),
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

    const inputImages = modelShot
      ? modelShot.images
      : recolor
        ? recolor.images
        : [
          await prepareSourceImage(
            supabase,
            organizationId,
            jobId,
            row,
          ),
        ];
    const sourceConverted = inputImages.some(
      (image) => image.converted,
    );

    const openAiForm = new FormData();
    openAiForm.set("model", model);
    for (const image of inputImages) {
      const imageArrayBuffer = image.bytes.buffer.slice(
        image.bytes.byteOffset,
        image.bytes.byteOffset + image.bytes.byteLength,
      ) as ArrayBuffer;

      openAiForm.append(
        "image[]",
        new File([imageArrayBuffer], image.fileName, {
          type: image.mimeType,
        }),
      );
    }
    openAiForm.set("prompt", prompt);
    // Packshots staand (4:5, net als de fotobewerker), zodat lange jurken passen.
    // Modelfoto's staand (2:3) en groot genoeg voor de webshop; boven
    // 2560x1440 pixels noemt OpenAI de resolutie experimenteel.
    openAiForm.set(
      "size",
      isModelShot ? "1536x2304" : "1024x1280",
    );
    openAiForm.set(
      "quality",
      isModelShot ? "high" : "medium",
    );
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
        signal: AbortSignal.timeout(280_000),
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

    const generatedBuffer = Buffer.from(
      imageBase64,
      "base64",
    );
    const imageBuffer =
      recolor && recolorHex
        ? await correctGeneratedColor(generatedBuffer, recolorHex)
        : generatedBuffer;

    const resultPath = [
      organizationId,
      "results",
      jobId,
      `${isModelShot ? "model-shot" : "packshot"}-${Date.now()}.png`,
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
      sourceConverted,
      costUsd: usageCost(model, openAiBody?.usage),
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
