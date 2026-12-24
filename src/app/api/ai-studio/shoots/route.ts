import { NextResponse } from "next/server";
import {
  AiStudioApiError,
  MODEL_STUDIO_MIGRATION_MESSAGE,
  aiStudioErrorResponse,
  asText,
  getAiStudioContext,
  isMissingModelStudioSchema,
} from "@/lib/ai-studio/server";
import {
  currentPhotoColor,
  photoColorKey,
} from "@/lib/ai-studio/photo-color";
import { loadMasterColors } from "@/lib/ai-studio/photo-color-server";
import {
  MODEL_SHOT_LOCATIONS,
  MODEL_SHOT_POSES,
  locationLabel,
  packshotSide,
  requiredSide,
  shootPresetName,
  type OutfitArticle,
} from "@/lib/ai-studio/model-studio";

const MAX_ARTICLES = 6;
const MAX_PACKSHOTS = MAX_ARTICLES * 2;

/**
 * Maakt een fotoshoot aan: per gekozen pose één MODEL_SHOT-opdracht met
 * status CONCEPT. Er wordt hier nog niets gegenereerd; dat doet de client
 * daarna per opdracht via /api/ai-studio/jobs/[id]/generate.
 */
export async function POST(request: Request) {
  try {
    const { supabase, organizationId, userId } = await getAiStudioContext();
    const body = (await request.json().catch(() => null)) as {
      modelId?: unknown;
      packshotJobIds?: unknown;
      poses?: unknown;
      poseStyle?: unknown;
      location?: unknown;
      instructions?: unknown;
    } | null;

    if (!body) throw new AiStudioApiError("Ongeldig verzoek.");

    const modelId = asText(body.modelId);
    const packshotJobIds = Array.isArray(body.packshotJobIds)
      ? [...new Set(body.packshotJobIds.map(asText).filter(Boolean))]
      : [];
    const poses = Array.isArray(body.poses)
      ? MODEL_SHOT_POSES.filter((pose) =>
          (body.poses as unknown[]).map(asText).includes(pose.value),
        )
      : [];
    const poseStyle =
      asText(body.poseStyle) === "FREESTYLE" ? "FREESTYLE" : "UPRIGHT";
    const location = asText(body.location);
    const instructions = asText(body.instructions).slice(0, 1500);

    if (!modelId) throw new AiStudioApiError("Kies eerst een model.");
    if (packshotJobIds.length === 0) {
      throw new AiStudioApiError("Kies minstens één goedgekeurde packshot.");
    }
    if (packshotJobIds.length > MAX_PACKSHOTS) {
      throw new AiStudioApiError(
        `Een fotoshoot kan maximaal ${MAX_PACKSHOTS} packshots gebruiken.`,
      );
    }
    if (poses.length === 0) throw new AiStudioApiError("Kies minstens één pose.");
    if (
      location !== "custom" &&
      !MODEL_SHOT_LOCATIONS.some((item) => item.value === location)
    ) {
      throw new AiStudioApiError("Kies een locatie.");
    }
    if (location === "custom" && !instructions) {
      throw new AiStudioApiError(
        "Beschrijf de eigen locatie in de instructie.",
      );
    }

    const { data: model, error: modelError } = await supabase
      .from("ai_studio_models")
      .select("id, name, active")
      .eq("organization_id", organizationId)
      .eq("id", modelId)
      .maybeSingle();

    if (modelError) {
      throw new AiStudioApiError(
        isMissingModelStudioSchema(modelError.message)
          ? MODEL_STUDIO_MIGRATION_MESSAGE
          : modelError.message,
        500,
      );
    }
    if (!model) throw new AiStudioApiError("Het gekozen model bestaat niet meer.", 404);

    const { data: packshots, error: packshotError } = await supabase
      .from("ai_studio_jobs")
      .select("*")
      .eq("organization_id", organizationId)
      .in("id", packshotJobIds);

    if (packshotError) throw new AiStudioApiError(packshotError.message, 500);

    const byId = new Map((packshots ?? []).map((row) => [asText(row.id), row]));
    const ordered = packshotJobIds.map((id) => byId.get(id));

    if (ordered.some((row) => !row)) {
      throw new AiStudioApiError("Een gekozen packshot bestaat niet meer.", 404);
    }

    for (const row of ordered) {
      if (
        row!.job_type !== "PRODUCT_SHOT" ||
        row!.status !== "COMPLETED" ||
        !row!.result_path ||
        row!.asset_status !== "APPROVED" ||
        !row!.article_id
      ) {
        throw new AiStudioApiError(
          `${asText(row!.article_code)} is geen goedgekeurde packshot van een artikel.`,
        );
      }
    }

    const masterColors = await loadMasterColors(supabase, organizationId);
    const outfit: OutfitArticle[] = [];
    for (const row of ordered) {
      const id = asText(row!.article_id);
      const color = currentPhotoColor(row!.color_id, row!.color_name, masterColors);
      const known = outfit.find((article) => article.id === id);
      if (!known) {
        outfit.push({
          id,
          code: asText(row!.article_code),
          name: asText(row!.article_name),
          colorId: color.id,
          colorName: color.name,
        });
      } else if (
        photoColorKey(color) !==
        photoColorKey({ id: known.colorId ?? "", name: known.colorName ?? "" })
      ) {
        throw new AiStudioApiError(
          `De gekozen packshots van ${known.name} hebben niet dezelfde kleur (${
            known.colorName || "geen kleur"
          } en ${color.name || "geen kleur"}). Kies één kleur, of vul de kleur in de Bibliotheek in.`,
        );
      }
    }

    if (outfit.length > MAX_ARTICLES) {
      throw new AiStudioApiError(
        `Een outfit mag uit maximaal ${MAX_ARTICLES} kledingstukken bestaan.`,
      );
    }

    // Een kant waarvan geen foto is, zou de AI moeten verzinnen.
    for (const pose of poses) {
      const side = requiredSide(pose.value);
      const missing = outfit.filter(
        (article) =>
          !ordered.some(
            (row) =>
              asText(row!.article_id) === article.id &&
              packshotSide(row!.pose) === side,
          ),
      );
      if (missing.length > 0) {
        throw new AiStudioApiError(
          `Voor de pose ${pose.label.toLocaleLowerCase("nl-NL")} ontbreekt een goedgekeurde packshot van de ${
            side === "BACK" ? "achterkant" : "voorkant"
          } van ${missing.map((article) => article.name).join(", ")}.`,
        );
      }
    }

    const shootId = crypto.randomUUID();
    const now = new Date().toISOString();
    const first = outfit[0];
    const outfitName = outfit.map((article) => article.name).join(" + ");
    const presetName = shootPresetName(
      location === "custom" ? "Eigen locatie" : locationLabel(location),
      poseStyle,
    );

    const rows = poses.map((pose) => ({
      organization_id: organizationId,
      article_id: first.id,
      article_code: first.code,
      article_name: outfitName.slice(0, 200),
      job_type: "MODEL_SHOT",
      status: "CONCEPT",
      preset_name: presetName,
      instructions,
      model_id: modelId,
      shoot_id: shootId,
      pose: pose.value,
      shoot_location: location,
      outfit_articles: outfit,
      // Voor- en achterkant krijgen alleen hun eigen kant mee; een
      // zijaanzicht heeft aan beide kanten houvast.
      source_job_ids: ordered
        .filter(
          (row) =>
            pose.value === "SIDE" ||
            packshotSide(row!.pose) === requiredSide(pose.value),
        )
        .map((row) => asText(row!.id)),
      created_by: userId,
      created_at: now,
      updated_at: now,
    }));

    // Eén voor één invoegen: de versie-trigger nummert per artikel en type.
    const jobs: { id: string; pose: string }[] = [];
    for (const row of rows) {
      const { data, error } = await supabase
        .from("ai_studio_jobs")
        .insert(row)
        .select("id, pose")
        .single();

      if (error || !data) {
        if (jobs.length > 0) {
          await supabase
            .from("ai_studio_jobs")
            .delete()
            .eq("organization_id", organizationId)
            .in(
              "id",
              jobs.map((job) => job.id),
            );
        }
        const message = error?.message ?? "De fotoshoot kon niet worden opgeslagen.";
        throw new AiStudioApiError(
          isMissingModelStudioSchema(message)
            ? MODEL_STUDIO_MIGRATION_MESSAGE
            : message,
          500,
        );
      }
      jobs.push({ id: asText(data.id), pose: asText(data.pose) });
    }

    return NextResponse.json({ shootId, jobs }, { status: 201 });
  } catch (error) {
    return aiStudioErrorResponse(error, "De fotoshoot kon niet worden aangemaakt.");
  }
}
