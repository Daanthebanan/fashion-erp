import { NextResponse } from "next/server";
import {
  AiStudioApiError,
  MODEL_STUDIO_MIGRATION_MESSAGE,
  aiStudioErrorResponse,
  asText,
  getAiStudioContext,
  isMissingModelStudioSchema,
  mapAiStudioModel,
} from "@/lib/ai-studio/server";

type DatabaseRow = Record<string, unknown>;

export async function GET() {
  try {
    const { supabase, organizationId } = await getAiStudioContext();

    const { data, error } = await supabase
      .from("ai_studio_models")
      .select("*")
      .eq("organization_id", organizationId)
      .order("name", { ascending: true });

    if (error) {
      if (isMissingModelStudioSchema(error.message)) {
        return NextResponse.json(
          { error: MODEL_STUDIO_MIGRATION_MESSAGE, migrationRequired: true },
          { status: 503 },
        );
      }
      throw new AiStudioApiError(error.message, 500);
    }

    const models = await Promise.all(
      (data ?? []).map((row) => mapAiStudioModel(supabase, row as DatabaseRow)),
    );

    return NextResponse.json(models);
  } catch (error) {
    return aiStudioErrorResponse(error, "De modellen konden niet worden geladen.");
  }
}

/** Legt de naam en omschrijving vast; foto's volgen via /models/[id]/photos. */
export async function POST(request: Request) {
  try {
    const { supabase, organizationId, userId } = await getAiStudioContext();
    const body = (await request.json().catch(() => null)) as {
      name?: unknown;
      description?: unknown;
    } | null;
    const name = asText(body?.name).slice(0, 80);

    if (!name) {
      throw new AiStudioApiError("Geef het model een naam.");
    }

    const { data, error } = await supabase
      .from("ai_studio_models")
      .insert({
        organization_id: organizationId,
        name,
        description: asText(body?.description).slice(0, 1000),
        created_by: userId,
      })
      .select("*")
      .single();

    if (error || !data) {
      const message = error?.message ?? "Het model kon niet worden opgeslagen.";
      throw new AiStudioApiError(
        isMissingModelStudioSchema(message)
          ? MODEL_STUDIO_MIGRATION_MESSAGE
          : message,
        500,
      );
    }

    return NextResponse.json(
      await mapAiStudioModel(supabase, data as DatabaseRow),
      { status: 201 },
    );
  } catch (error) {
    return aiStudioErrorResponse(error, "Het model kon niet worden opgeslagen.");
  }
}
