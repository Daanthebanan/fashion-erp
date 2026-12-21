import { NextResponse } from "next/server";
import { AccessError, getAccess, requireAgency } from "@/lib/auth/access";

export const dynamic = "force-dynamic";

/**
 * Een conceptorder klaarzetten voor bevestiging door de merkhouder.
 * Daarna kan een agent de order niet meer wijzigen; de binnendienst
 * bevestigt hem of zet hem terug (DELETE) zodat de agent verder kan.
 */
export async function POST(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return update(params, true);
}

export async function DELETE(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return update(params, false);
}

async function update(params: Promise<{ id: string }>, submit: boolean) {
  try {
    const { id } = await params;
    const access = await getAccess();
    requireAgency(access);

    if (!submit && access.isAgent) {
      throw new AccessError("Alleen de binnendienst kan een order terugzetten.", 403);
    }

    let query = access.supabase
      .from("sales_orders")
      .select("*")
      .eq("organization_id", access.organizationId)
      .eq("id", id);

    if (access.isAgent) query = query.eq("agency_id", access.agencyId);

    const { data: order, error } = await query.maybeSingle();

    if (error) throw new AccessError(error.message, 500);
    if (!order) throw new AccessError("Verkooporder niet gevonden.", 404);
    if (order.status !== "Concept") {
      throw new AccessError("Alleen een conceptorder kan worden klaargezet.", 400);
    }

    const { error: updateError } = await access.supabase
      .from("sales_orders")
      .update({
        submitted_at: submit ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      })
      .eq("organization_id", access.organizationId)
      .eq("id", id);

    if (updateError) throw new AccessError(updateError.message, 500);

    return NextResponse.json({ ok: true, submitted: submit });
  } catch (error) {
    const status = error instanceof AccessError ? error.status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Klaarzetten mislukt." },
      { status },
    );
  }
}
