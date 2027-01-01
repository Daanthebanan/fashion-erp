import { NextResponse } from "next/server";
import { AccessError, getAccess, requireAgency } from "@/lib/auth/access";

export const dynamic = "force-dynamic";

/**
 * Een order uit de klantomgeving is bekeken door de binnendienst: dan
 * verdwijnt hij bij "Te doen" op het dashboard. Verandert verder niets
 * aan de order.
 */
export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const access = await getAccess();
    requireAgency(access);
    if (access.isAgent) return NextResponse.json({ ok: true, skipped: true });

    const { data: order, error } = await access.supabase
      .from("sales_orders")
      .select("id, profile")
      .eq("organization_id", access.organizationId)
      .eq("id", id)
      .maybeSingle();
    if (error) throw new AccessError(error.message, 500);
    if (!order) throw new AccessError("Verkooporder niet gevonden.", 404);

    const profile = (order.profile ?? {}) as Record<string, unknown>;
    if (profile.source !== "klantomgeving" || profile.portalSeenAt) {
      return NextResponse.json({ ok: true });
    }

    const { error: updateError } = await access.supabase
      .from("sales_orders")
      .update({ profile: { ...profile, portalSeenAt: new Date().toISOString() } })
      .eq("organization_id", access.organizationId)
      .eq("id", id);
    if (updateError) throw new AccessError(updateError.message, 500);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const status = error instanceof AccessError ? error.status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Bijwerken mislukt." },
      { status },
    );
  }
}
