import { NextResponse } from "next/server";
import { AccessError, getAccess, requireInternal } from "@/lib/auth/access";

export const dynamic = "force-dynamic";

type Row = Record<string, unknown>;

/** Een levering afvinken als gefactureerd in Exact (POST) of terugzetten (DELETE). */
export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  return update(params, true);
}

export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  return update(params, false);
}

async function update(params: Promise<{ id: string }>, invoiced: boolean) {
  try {
    const { id } = await params;
    const access = await getAccess();
    requireInternal(access);

    const { data: delivery, error } = await access.supabase
      .from("sales_deliveries")
      .select("id, sales_order_id")
      .eq("organization_id", access.organizationId)
      .eq("id", id)
      .maybeSingle();

    if (error) throw new AccessError(error.message, 500);
    if (!delivery) throw new AccessError("Levering niet gevonden.", 404);

    const { data: order, error: orderError } = await access.supabase
      .from("sales_orders")
      .select("id, profile")
      .eq("organization_id", access.organizationId)
      .eq("id", delivery.sales_order_id)
      .single();

    if (orderError) throw new AccessError(orderError.message, 500);

    const profile = (order.profile ?? {}) as Row;
    const invoicedDeliveries = { ...((profile.invoicedDeliveries ?? {}) as Row) };
    if (invoiced) invoicedDeliveries[id] = new Date().toISOString();
    else delete invoicedDeliveries[id];

    const { error: updateError } = await access.supabase
      .from("sales_orders")
      .update({ profile: { ...profile, invoicedDeliveries }, updated_at: new Date().toISOString() })
      .eq("organization_id", access.organizationId)
      .eq("id", order.id);

    if (updateError) throw new AccessError(updateError.message, 500);

    return NextResponse.json({ ok: true, invoiced });
  } catch (error) {
    const status = error instanceof AccessError ? error.status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Bijwerken mislukt." },
      { status },
    );
  }
}
