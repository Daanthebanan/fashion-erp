import { NextResponse } from "next/server";
import {
  AI_STUDIO_BUCKET,
  AiStudioApiError,
  aiStudioErrorResponse,
  asText,
  getAiStudioContext,
} from "@/lib/ai-studio/server";
import { sourceImagePath, sourceImageProblem } from "@/lib/ai-studio/source-image";

/**
 * Geeft een eenmalige uploadlink voor een bronfoto. De browser uploadt
 * rechtstreeks naar de opslag, want Vercel weigert verzoeken boven 4,5 MB.
 * Daarna legt POST /api/ai-studio/jobs de opdracht vast.
 */
export async function POST(request: Request) {
  try {
    const { supabase, organizationId } = await getAiStudioContext();
    const body = (await request.json().catch(() => null)) as {
      fileName?: unknown;
      mimeType?: unknown;
      size?: unknown;
    } | null;

    const problem = sourceImageProblem(Number(body?.size), asText(body?.mimeType));
    if (problem) throw new AiStudioApiError(problem);

    const path = sourceImagePath(
      organizationId,
      crypto.randomUUID(),
      asText(body?.fileName),
    );
    const { data, error } = await supabase.storage
      .from(AI_STUDIO_BUCKET)
      .createSignedUploadUrl(path);

    if (error || !data) {
      throw new AiStudioApiError(
        `De upload kon niet worden voorbereid: ${error?.message ?? "onbekende fout"}`,
        500,
      );
    }

    return NextResponse.json({ path, token: data.token }, { status: 201 });
  } catch (error) {
    return aiStudioErrorResponse(error, "De upload kon niet worden voorbereid.");
  }
}
