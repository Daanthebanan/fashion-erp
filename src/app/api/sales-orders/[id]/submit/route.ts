import { NextResponse } from "next/server";
import { AccessError, getAccess, requireAgency } from "@/lib/auth/access";
import { sendAgentOrderConfirmation, validSignature } from "@/lib/portal/agent-order-mail";
import { acceptSalesTerms } from "@/lib/legal/sales-terms-server";
import { appOrigin } from "@/lib/portal/manage";

export const dynamic = "force-dynamic";

/**
 * Een conceptorder plaatsen. Plaatst een agent hem, dan is de order direct
 * bevestigd en kan de agent niets meer wijzigen. De binnendienst kan een
 * klaargezet concept terugzetten (DELETE) zodat de agent verder kan.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  return update(params, true, body ?? {});
}

export async function DELETE(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return update(params, false);
}

async function update(
  params: Promise<{ id: string }>,
  submit: boolean,
  body: Record<string, unknown> = {},
) {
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

    // Een agent plaatst de order definitief: die staat dan meteen op
    // Bevestigd; Ophea hoeft niets meer te bevestigen.
    if (submit && access.isAgent) {
      // Eerst laat de agent de klant tekenen en akkoord gaan met de voorwaarden.
      const signed = validSignature(body);
      if (!signed) {
        throw new AccessError("Laat de klant tekenen en akkoord gaan met de verkoopvoorwaarden.", 400);
      }
      const terms = await acceptSalesTerms(access.supabase, access.organizationId, body.termsVersionId);
      if (!terms.ok) throw new AccessError(terms.message, terms.reason === "changed" ? 409 : 400);
      const signedAt = new Date().toISOString();
      const { error: signError } = await access.supabase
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
      if (signError) throw new AccessError(signError.message, 400);

      const { error: placeError } = await access.supabase.rpc("agent_place_sales_order", {
        p_order_id: id,
      });
      if (placeError) throw new AccessError(placeError.message, 400);
      await sendAgentOrderConfirmation({
        organizationId: access.organizationId,
        orderId: id,
        agentEmail: access.email,
        agentName: access.fullName,
        origin: await appOrigin(),
      });
      return NextResponse.json({ ok: true, submitted: true });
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
