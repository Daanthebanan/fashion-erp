import { NextResponse } from "next/server";
import {
  AI_STUDIO_BUCKET,
  AiStudioApiError,
  aiStudioErrorResponse,
  asText,
  getAiStudioContext,
  listModelPhotoPaths,
  mapAiStudioModel,
} from "@/lib/ai-studio/server";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const modelId = asText((await context.params).id);
    const { supabase, organizationId } = await getAiStudioContext();
    const body = (await request.json().catch(() => null)) as {
      name?: unknown;
      description?: unknown;
      active?: unknown;
    } | null;

    if (!modelId || !body) {
      throw new AiStudioApiError("Ongeldig verzoek.");
    }

    const update: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (body.name !== undefined) {
      const name = asText(body.name).slice(0, 80);
      if (!name) throw new AiStudioApiError("Geef het model een naam.");
      update.name = name;
    }
    if (body.description !== undefined) {
      update.description = asText(body.description).slice(0, 1000);
    }
    if (typeof body.active === "boolean") {
      update.active = body.active;
    }

    const { data, error } = await supabase
      .from("ai_studio_models")
      .update(update)
      .eq("organization_id", organizationId)
      .eq("id", modelId)
      .select("*")
      .maybeSingle();

    if (error) throw new AiStudioApiError(error.message, 500);
    if (!data) throw new AiStudioApiError("Het model is niet gevonden.", 404);

    return NextResponse.json(await mapAiStudioModel(supabase, data));
  } catch (error) {
    return aiStudioErrorResponse(error, "Het model kon niet worden bijgewerkt.");
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const modelId = asText((await context.params).id);
    const { supabase, organizationId } = await getAiStudioContext();

    const { data: model, error: findError } = await supabase
      .from("ai_studio_models")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("id", modelId)
      .maybeSingle();

    if (findError) throw new AiStudioApiError(findError.message, 500);
    if (!model) throw new AiStudioApiError("Het model is niet gevonden.", 404);

    const photoPaths = await listModelPhotoPaths(
      supabase,
      organizationId,
      modelId,
    );

    // Bestaande fotoshoots blijven bestaan; hun model_id wordt leeg (on delete set null).
    const { error: deleteError } = await supabase
      .from("ai_studio_models")
      .delete()
      .eq("organization_id", organizationId)
      .eq("id", modelId);

    if (deleteError) throw new AiStudioApiError(deleteError.message, 500);

    if (photoPaths.length > 0) {
      await supabase.storage.from(AI_STUDIO_BUCKET).remove(photoPaths);
    }

    return NextResponse.json({ deleted: true });
  } catch (error) {
    return aiStudioErrorResponse(error, "Het model kon niet worden verwijderd.");
  }
}
