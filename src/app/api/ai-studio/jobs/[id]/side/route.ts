import { NextResponse } from "next/server";
import {
  AiStudioApiError,
  aiStudioErrorResponse,
  asText,
  getAiStudioContext,
} from "@/lib/ai-studio/server";

/** Legt vast of een packshot de voor- of achterkant van het artikel toont. */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const jobId = asText((await context.params).id);
    const body = (await request.json().catch(() => null)) as {
      side?: unknown;
    } | null;
    const side = asText(body?.side);

    if (!jobId || (side !== "FRONT" && side !== "BACK")) {
      throw new AiStudioApiError("Kies voorkant of achterkant.");
    }

    const { supabase, organizationId } = await getAiStudioContext();
    const { data, error } = await supabase
      .from("ai_studio_jobs")
      .update({ pose: side, updated_at: new Date().toISOString() })
      .eq("organization_id", organizationId)
      .eq("id", jobId)
      .eq("job_type", "PRODUCT_SHOT")
      .select("id, pose")
      .maybeSingle();

    if (error) throw new AiStudioApiError(error.message, 500);
    if (!data) throw new AiStudioApiError("De packshot is niet gevonden.", 404);

    return NextResponse.json(data);
  } catch (error) {
    return aiStudioErrorResponse(error, "De zijde kon niet worden opgeslagen.");
  }
}
