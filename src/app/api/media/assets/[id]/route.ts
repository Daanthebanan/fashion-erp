import { NextResponse } from "next/server";
import {
  ensurePrimaryImages,
  jobFiles,
  removeUnusedFiles,
} from "@/lib/media/server/delete-photo";
import { createClient } from "@/lib/supabase/server";

class ApiError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function asString(value: unknown) {
  return String(value ?? "").trim();
}

async function getContext() {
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

  const { data: memberships, error } =
    await supabase
      .from("organization_members")
      .select("organization_id")
      .eq("user_id", user.id)
      .eq("active", true);

  if (error) {
    throw new ApiError(error.message, 500);
  }

  const organizationIds = (memberships ?? [])
    .map((membership) =>
      asString(membership.organization_id),
    )
    .filter(Boolean);

  if (organizationIds.length === 0) {
    throw new ApiError(
      "Geen actieve organisatie gevonden.",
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

function errorResponse(error: unknown) {
  return NextResponse.json(
    {
      error:
        error instanceof Error
          ? error.message
          : "De afbeelding kon niet worden verwijderd.",
    },
    {
      status:
        error instanceof ApiError
          ? error.status
          : 500,
    },
  );
}

export async function DELETE(
  request: Request,
  context: {
    params: Promise<{ id: string }>;
  },
) {
  try {
    const { id } = await context.params;
    const assetId = asString(id);

    const url = new URL(request.url);
    const mode =
      url.searchParams.get("mode") ?? "delete";
    const productId = asString(
      url.searchParams.get("productId"),
    );

    if (!assetId) {
      throw new ApiError(
        "Ongeldige afbeelding.",
      );
    }

    const { supabase, organizationId } =
      await getContext();

    if (mode === "unlink") {
      if (!productId) {
        throw new ApiError(
          "Artikel-ID ontbreekt.",
        );
      }

      const { error } = await supabase
        .from("media_asset_links")
        .delete()
        .eq("organization_id", organizationId)
        .eq("asset_id", assetId)
        .eq("entity_type", "PRODUCT")
        .eq("entity_id", productId);

      if (error) {
        throw new ApiError(
          error.message,
          500,
        );
      }

      await ensurePrimaryImages(
        supabase,
        organizationId,
        [productId],
      );

      return NextResponse.json({
        unlinked: true,
        deleted: false,
      });
    }

    if (mode !== "delete") {
      throw new ApiError(
        "Onbekende verwijderactie.",
      );
    }

    const { data: asset, error: assetError } =
      await supabase
        .from("media_assets")
        .select(
          "storage_bucket, storage_path, ai_job_id",
        )
        .eq("organization_id", organizationId)
        .eq("id", assetId)
        .maybeSingle();

    if (assetError) {
      throw new ApiError(
        assetError.message,
        500,
      );
    }

    if (!asset) {
      throw new ApiError(
        "De afbeelding is niet meer aanwezig.",
        404,
      );
    }

    const { data: links, error: linksError } =
      await supabase
        .from("media_asset_links")
        .select(
          "entity_type, entity_id, is_primary",
        )
        .eq("organization_id", organizationId)
        .eq("asset_id", assetId);

    if (linksError) {
      throw new ApiError(
        linksError.message,
        500,
      );
    }

    const affectedProductIds = (
      links ?? []
    )
      .filter(
        (link) =>
          link.entity_type === "PRODUCT",
      )
      .map((link) =>
        asString(link.entity_id),
      )
      .filter(Boolean);

    // Hoort de foto bij een AI-versie, dan verdwijnt die versie ook; anders
    // blijft in de Bibliotheek een versie zonder afbeelding achter.
    const jobId = asString(asset.ai_job_id);
    const files = [
      { bucket: asset.storage_bucket, path: asset.storage_path },
    ];

    if (jobId) {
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

      if (job) {
        files.push(...jobFiles(job));
      }
    }

    const { error: deleteError } =
      await supabase
        .from("media_assets")
        .delete()
        .eq("organization_id", organizationId)
        .eq("id", assetId);

    if (deleteError) {
      throw new ApiError(
        deleteError.message,
        500,
      );
    }

    if (jobId) {
      const { error: deleteJobError } =
        await supabase
          .from("ai_studio_jobs")
          .delete()
          .eq("organization_id", organizationId)
          .eq("id", jobId);

      if (deleteJobError) {
        throw new ApiError(
          deleteJobError.message,
          500,
        );
      }
    }

    await removeUnusedFiles(
      supabase,
      organizationId,
      files,
    );

    await ensurePrimaryImages(
      supabase,
      organizationId,
      affectedProductIds,
    );

    return NextResponse.json({
      unlinked: true,
      deleted: true,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
