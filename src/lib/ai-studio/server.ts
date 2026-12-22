import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const AI_STUDIO_BUCKET = "ai-studio";

export type AiStudioApiContext = {
  supabase: Awaited<ReturnType<typeof createClient>>;
  organizationId: string;
  userId: string;
};

export class AiStudioApiError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "AiStudioApiError";
    this.status = status;
  }
}

export function aiStudioErrorResponse(
  error: unknown,
  fallback: string,
) {
  if (error instanceof AiStudioApiError) {
    return NextResponse.json(
      { error: error.message },
      { status: error.status },
    );
  }

  return NextResponse.json(
    { error: error instanceof Error ? error.message : fallback },
    { status: 500 },
  );
}

export function asText(value: unknown) {
  return String(value ?? "").trim();
}

/** Ingelogde gebruiker plus de actieve organisatie, zoals in de andere AI Studio-routes. */
export async function getAiStudioContext(): Promise<AiStudioApiContext> {
  const supabase = await createClient();

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    throw new AiStudioApiError("Je sessie is verlopen. Log opnieuw in.", 401);
  }

  const { data: memberships, error: membershipError } = await supabase
    .from("organization_members")
    .select("organization_id")
    .eq("user_id", user.id)
    .eq("active", true);

  if (membershipError) {
    throw new AiStudioApiError(membershipError.message, 500);
  }

  const organizationIds = (memberships ?? [])
    .map((membership) => asText(membership.organization_id))
    .filter(Boolean);

  if (organizationIds.length === 0) {
    throw new AiStudioApiError("Er is geen actieve organisatie gekoppeld.", 403);
  }

  const { data: preference } = await supabase
    .from("user_preferences")
    .select("active_organization_id")
    .eq("user_id", user.id)
    .maybeSingle();

  const preferred = asText(preference?.active_organization_id);

  return {
    supabase,
    userId: user.id,
    organizationId: organizationIds.includes(preferred)
      ? preferred
      : organizationIds[0],
  };
}

export async function createAiStudioSignedUrl(
  supabase: AiStudioApiContext["supabase"],
  path: string | null | undefined,
  bucket = AI_STUDIO_BUCKET,
) {
  if (!path) return null;

  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(path, 60 * 60);

  return error ? null : data.signedUrl;
}

/** Herkent de fout die Supabase geeft zolang de Model Studio-migratie nog niet is uitgevoerd. */
export function isMissingModelStudioSchema(message: string) {
  return (
    /ai_studio_models|outfit_articles|shoot_id|model_id|source_job_ids|shoot_location/.test(
      message,
    ) &&
    /does not exist|could not find|schema cache/i.test(message)
  );
}

export const MODEL_STUDIO_MIGRATION_MESSAGE =
  "Model Studio is nog niet geactiveerd: voer eerst de migratie 202612230001_ai_studio_model_studio.sql uit in de Supabase SQL Editor.";

/** Referentiefoto's staan in de storagemap van het model, oudste eerst. */
export async function listModelPhotoPaths(
  supabase: AiStudioApiContext["supabase"],
  organizationId: string,
  modelId: string,
) {
  const folder = `${organizationId}/models/${modelId}`;
  const { data, error } = await supabase.storage
    .from(AI_STUDIO_BUCKET)
    .list(folder, { sortBy: { column: "name", order: "asc" } });

  if (error) {
    throw new AiStudioApiError(
      `Modelfoto's ophalen is mislukt: ${error.message}`,
      500,
    );
  }

  return (data ?? [])
    .filter((item) => item.id && !item.name.startsWith("."))
    .map((item) => `${folder}/${item.name}`);
}

export async function mapAiStudioModel(
  supabase: AiStudioApiContext["supabase"],
  row: Record<string, unknown>,
) {
  const paths = await listModelPhotoPaths(
    supabase,
    asText(row.organization_id),
    asText(row.id),
  );

  return {
    id: asText(row.id),
    name: asText(row.name),
    description: asText(row.description),
    photos: await Promise.all(
      paths.map(async (path) => ({
        name: path.split("/").pop() ?? "",
        url: await createAiStudioSignedUrl(supabase, path),
      })),
    ),
    active: Boolean(row.active ?? true),
    createdAt: asText(row.created_at),
  };
}
