import { NextResponse } from "next/server";
import { AccessError, getAccess, requireAgency } from "@/lib/auth/access";
import { sendAgentOrderConfirmation, validSignature } from "@/lib/portal/agent-order-mail";
import { acceptSalesTerms } from "@/lib/legal/sales-terms-server";
import { appOrigin } from "@/lib/portal/manage";

export const dynamic = "force-dynamic";

/**
 * De binnendienst laat een klant een bestaande order digitaal ondertekenen
 * (bijv. op de showroom of een beurs). Slaat handtekening en akkoord op en
 * stuurt dezelfde bevestiging met handtekening naar klant en bedrijf.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const access = await getAccess();
    requireAgency(access);
    if (access.isAgent) throw new AccessError("Een agent laat tekenen bij het plaatsen van de order.", 403);

    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const signed = validSignature(body);
    if (!signed) throw new AccessError("Laat de klant tekenen en akkoord gaan met de verkoopvoorwaarden.", 400);

    const { data: order, error } = await access.supabase
      .from("sales_orders")
      .select("id, status, profile")
      .eq("organization_id", access.organizationId)
      .eq("id", id)
      .maybeSingle();
    if (error) throw new AccessError(error.message, 500);
    if (!order) throw new AccessError("Verkooporder niet gevonden.", 404);
    if (order.status === "Geannuleerd") throw new AccessError("Een geannuleerde order kan niet worden ondertekend.", 400);

    const terms = await acceptSalesTerms(access.supabase, access.organizationId, body.termsVersionId);
    if (!terms.ok) throw new AccessError(terms.message, terms.reason === "changed" ? 409 : 400);
    const signedAt = new Date().toISOString();
    const { error: updateError } = await access.supabase
      .from("sales_orders")
      .update({
        profile: {
          ...((order.profile ?? {}) as Record<string, unknown>),
          signature: { name: signed.signerName, image: signed.signature, signedAt },
          termsAcceptedAt: signedAt,
          ...terms.profile,
        },
      })
      .eq("organization_id", access.organizationId)
      .eq("id", id);
    if (updateError) throw new AccessError(updateError.message, 500);

    await sendAgentOrderConfirmation({
      organizationId: access.organizationId,
      orderId: id,
      agentEmail: access.email,
      agentName: access.fullName,
      origin: await appOrigin(),
      viaAgent: false,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const status = error instanceof AccessError ? error.status : 500;
    return NextResponse.json({ error: error instanceof Error ? error.message : "Ondertekenen mislukt." }, { status });
  }
}
