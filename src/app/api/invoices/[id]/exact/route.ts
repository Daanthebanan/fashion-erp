import { NextResponse } from "next/server";
import { AccessError, getAccess, requireInternal } from "@/lib/auth/access";

export const dynamic = "force-dynamic";

/** Factuur afvinken als handmatig geboekt in Exact (POST) of terugzetten (DELETE). */
export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  return update(params, true);
}

export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  return update(params, false);
}

async function update(params: Promise<{ id: string }>, booked: boolean) {
  try {
    const { id } = await params;
    const access = await getAccess();
    requireInternal(access);

    const { data: invoice, error } = await access.supabase
      .from("invoices")
      .select("id, profile")
      .eq("organization_id", access.organizationId)
      .eq("id", id)
      .maybeSingle();
    if (error) throw new AccessError(error.message, 500);
    if (!invoice) throw new AccessError("Factuur niet gevonden.", 404);

    const profile = (invoice.profile ?? {}) as Record<string, unknown>;
    const { error: updateError } = await access.supabase
      .from("invoices")
      .update({
        profile: { ...profile, bookedInExactAt: booked ? new Date().toISOString() : null },
        updated_at: new Date().toISOString(),
      })
      .eq("organization_id", access.organizationId)
      .eq("id", id);
    if (updateError) throw new AccessError(updateError.message, 500);

    return NextResponse.json({ ok: true, booked });
  } catch (error) {
    const status = error instanceof AccessError ? error.status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Bijwerken mislukt." },
      { status },
    );
  }
}
