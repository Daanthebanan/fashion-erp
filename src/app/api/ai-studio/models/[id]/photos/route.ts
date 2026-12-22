import { NextResponse } from "next/server";
import { MAX_MODEL_PHOTOS } from "@/lib/ai-studio/model-studio";
import {
  AI_STUDIO_BUCKET,
  AiStudioApiError,
  aiStudioErrorResponse,
  asText,
  getAiStudioContext,
  listModelPhotoPaths,
  mapAiStudioModel,
} from "@/lib/ai-studio/server";

const MAX_FILE_SIZE = 4 * 1024 * 1024;
const extensions: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

type RouteContext = { params: Promise<{ id: string }> };

async function getModel(context: RouteContext) {
  const modelId = asText((await context.params).id);
  const { supabase, organizationId } = await getAiStudioContext();
  const { data, error } = await supabase
    .from("ai_studio_models")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("id", modelId)
    .maybeSingle();

  if (error) throw new AiStudioApiError(error.message, 500);
  if (!data) throw new AiStudioApiError("Het model is niet gevonden.", 404);

  return {
    supabase,
    model: data as Record<string, unknown>,
    paths: await listModelPhotoPaths(supabase, organizationId, modelId),
    folder: `${organizationId}/models/${modelId}`,
  };
}

/** Voegt één foto toe; de client stuurt meerdere foto's na elkaar. */
export async function POST(request: Request, context: RouteContext) {
  try {
    const { supabase, model, paths, folder } = await getModel(context);
    const file = (await request.formData()).get("photo");

    if (!(file instanceof File) || file.size === 0) {
      throw new AiStudioApiError("Kies eerst een foto.");
    }
    if (!extensions[file.type]) {
      throw new AiStudioApiError("Gebruik een JPG-, PNG- of WebP-afbeelding.");
    }
    if (file.size > MAX_FILE_SIZE) {
      throw new AiStudioApiError("De foto mag maximaal 4 MB groot zijn.");
    }
    if (paths.length >= MAX_MODEL_PHOTOS) {
      throw new AiStudioApiError(
        `Een model kan maximaal ${MAX_MODEL_PHOTOS} foto's hebben.`,
      );
    }

    // De tijd vooraan houdt de foto's op volgorde van toevoegen.
    const path = `${folder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${extensions[file.type]}`;
    const { error } = await supabase.storage
      .from(AI_STUDIO_BUCKET)
      .upload(path, await file.arrayBuffer(), {
        contentType: file.type,
        upsert: false,
      });

    if (error) {
      throw new AiStudioApiError(`Foto uploaden is mislukt: ${error.message}`, 500);
    }

    return NextResponse.json(await mapAiStudioModel(supabase, model), {
      status: 201,
    });
  } catch (error) {
    return aiStudioErrorResponse(error, "De foto kon niet worden toegevoegd.");
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const { supabase, model, paths, folder } = await getModel(context);
    const path = `${folder}/${asText(new URL(request.url).searchParams.get("name"))}`;

    if (!paths.includes(path)) {
      throw new AiStudioApiError("De foto is niet gevonden.", 404);
    }

    const { error } = await supabase.storage.from(AI_STUDIO_BUCKET).remove([path]);
    if (error) throw new AiStudioApiError(error.message, 500);

    return NextResponse.json(await mapAiStudioModel(supabase, model));
  } catch (error) {
    return aiStudioErrorResponse(error, "De foto kon niet worden verwijderd.");
  }
}
