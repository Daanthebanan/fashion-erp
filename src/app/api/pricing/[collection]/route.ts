import { NextResponse } from "next/server";
import { AccessError, getAccess, requireInternal } from "@/lib/auth/access";
import { isMissingTable, isPricingCollection, pricingConfig } from "@/lib/pricing/server";

export const dynamic = "force-dynamic";

/** Eén prijsregel opslaan (nieuw of gewijzigd). */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ collection: string }> },
) {
  try {
    const { collection } = await params;
    if (!isPricingCollection(collection)) {
      throw new AccessError("Onbekend soort prijsgegevens.", 404);
    }

    const access = await getAccess();
    requireInternal(access);

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const id = String(body?.id ?? "").trim();
    if (!body || !id || id.length > 200) {
      throw new AccessError("Ongeldige prijsregel.", 400);
    }

    const config = pricingConfig[collection];
    const { data, error } = await access.supabase
      .from(config.table)
      .upsert(config.toRow(access.organizationId, body), {
        onConflict: "organization_id,id",
      })
      .select("*")
      .single();

    if (error && isMissingTable(error)) {
      throw new AccessError(
        "Prijzen opslaan kan pas als de nieuwe prijstabellen in de database staan (migratie 202701010001).",
        503,
      );
    }
    if (error) throw new AccessError(error.message, 500);
    return NextResponse.json(config.fromRow(data as Record<string, unknown>));
  } catch (error) {
    const status = error instanceof AccessError ? error.status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Opslaan is mislukt." },
      { status },
    );
  }
}
