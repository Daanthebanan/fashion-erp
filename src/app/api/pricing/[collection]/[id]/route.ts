import { NextResponse } from "next/server";
import { AccessError, getAccess, requireInternal } from "@/lib/auth/access";
import { isMissingTable, isPricingCollection, pricingConfig } from "@/lib/pricing/server";

export const dynamic = "force-dynamic";

/** Eén prijsregel verwijderen. */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ collection: string; id: string }> },
) {
  try {
    const { collection, id } = await params;
    if (!isPricingCollection(collection)) {
      throw new AccessError("Onbekend soort prijsgegevens.", 404);
    }

    const access = await getAccess();
    requireInternal(access);

    const { error } = await access.supabase
      .from(pricingConfig[collection].table)
      .delete()
      .eq("organization_id", access.organizationId)
      .eq("id", decodeURIComponent(id));

    if (error && isMissingTable(error)) {
      throw new AccessError(
        "Prijzen opslaan kan pas als de nieuwe prijstabellen in de database staan (migratie 202701010001).",
        503,
      );
    }
    if (error) throw new AccessError(error.message, 500);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const status = error instanceof AccessError ? error.status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Verwijderen is mislukt." },
      { status },
    );
  }
}
