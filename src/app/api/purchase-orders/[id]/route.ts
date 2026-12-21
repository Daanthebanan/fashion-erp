import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function PATCH(
  request: Request,
  context: {
    params: Promise<{ id: string }>;
  },
) {
  const { id } = await context.params;

  const body = await request.json();

  const supabase = await createClient();

  const { data: userData } =
    await supabase.auth.getUser();

  if (!userData.user) {
    return NextResponse.json(
      { error: "Geen gebruiker." },
      { status: 401 },
    );
  }

  const { data, error } =
    await supabase
      .from("purchase_orders")
      .update({
        status: body.status,
      })
      .eq("id", id)
      .select("*")
      .single();

  if (error) {
    return NextResponse.json(
      { error: error.message },
      { status: 500 },
    );
  }

  return NextResponse.json(data);
}

export async function DELETE(
  _: Request,
  context: {
    params: Promise<{ id: string }>;
  },
) {
  const { id } = await context.params;

  console.log("DELETE PURCHASE ORDER", id);

  const supabase = await createClient();

  const { data: userData } =
    await supabase.auth.getUser();

  if (!userData.user) {
    return NextResponse.json(
      { error: "Geen gebruiker." },
      { status: 401 },
    );
  }

  const { error } =
    await supabase
      .from("purchase_orders")
      .delete()
      .eq("id", id);

  if (error) {
    return NextResponse.json(
      { error: error.message },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
  });
}

type EditLine = {
  variantId: string;
  orderedQuantity: number;
  purchasePrice: number;
};

/**
 * Een inkooporder aanpassen: regels toevoegen, aantallen en prijzen wijzigen
 * of regels verwijderen. Wat al ontvangen is, blijft beschermd: een regel
 * met ontvangsten kan niet weg en niet onder het ontvangen aantal.
 */
export async function PUT(
  request: Request,
  context: {
    params: Promise<{ id: string }>;
  },
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const supabase = await createClient();

    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      return NextResponse.json({ error: "Je sessie is verlopen." }, { status: 401 });
    }

    const { data: order, error: orderError } = await supabase
      .from("purchase_orders")
      .select("id, organization_id, status, purchase_order_lines(id, variant_id, ordered_quantity, received_quantity, unit_price)")
      .eq("id", id)
      .maybeSingle();

    if (orderError) throw new Error(orderError.message);
    if (!order) {
      return NextResponse.json({ error: "Inkooporder niet gevonden." }, { status: 404 });
    }
    if (order.status === "Ontvangen" || order.status === "Geannuleerd") {
      return NextResponse.json(
        { error: `Een inkooporder met status ${order.status} kan niet meer worden aangepast.` },
        { status: 400 },
      );
    }

    const wanted = new Map<string, EditLine>();
    for (const raw of (Array.isArray(body.lines) ? body.lines : []) as EditLine[]) {
      const variantId = String(raw.variantId ?? "");
      if (!variantId) continue;
      wanted.set(variantId, {
        variantId,
        orderedQuantity: Math.max(0, Math.round(Number(raw.orderedQuantity) || 0)),
        purchasePrice: Math.max(0, Number(raw.purchasePrice) || 0),
      });
    }

    const existing = (order.purchase_order_lines ?? []) as Array<{
      id: string;
      variant_id: string;
      ordered_quantity: number;
      received_quantity: number;
      unit_price: number;
    }>;

    // Controleer eerst alles, zodat er niets half wordt opgeslagen.
    for (const line of existing) {
      const received = Number(line.received_quantity ?? 0);
      const next = wanted.get(line.variant_id)?.orderedQuantity ?? 0;
      if (received > 0 && next < received) {
        return NextResponse.json(
          {
            error: `Van een regel zijn al ${received} stuks ontvangen; het aantal kan niet lager dan ${received}.`,
          },
          { status: 400 },
        );
      }
    }

    const finalLines = [...wanted.values()].filter((line) => line.orderedQuantity > 0);
    if (finalLines.length === 0) {
      return NextResponse.json(
        { error: "Een inkooporder moet minimaal één regel houden." },
        { status: 400 },
      );
    }

    const existingByVariant = new Map(existing.map((line) => [line.variant_id, line]));

    for (const line of existing) {
      const next = wanted.get(line.variant_id);
      if (!next || next.orderedQuantity === 0) {
        const { error } = await supabase.from("purchase_order_lines").delete().eq("id", line.id);
        if (error) throw new Error(error.message);
      } else if (
        Number(line.ordered_quantity) !== next.orderedQuantity ||
        Number(line.unit_price) !== next.purchasePrice
      ) {
        const { error } = await supabase
          .from("purchase_order_lines")
          .update({
            ordered_quantity: next.orderedQuantity,
            unit_price: next.purchasePrice,
            line_total: next.orderedQuantity * next.purchasePrice,
          })
          .eq("id", line.id);
        if (error) throw new Error(error.message);
      }
    }

    const inserts = finalLines
      .filter((line) => !existingByVariant.has(line.variantId))
      .map((line) => ({
        organization_id: order.organization_id,
        purchase_order_id: order.id,
        variant_id: line.variantId,
        ordered_quantity: line.orderedQuantity,
        received_quantity: 0,
        unit_price: line.purchasePrice,
        line_total: line.orderedQuantity * line.purchasePrice,
      }));

    if (inserts.length > 0) {
      const { error } = await supabase.from("purchase_order_lines").insert(inserts);
      if (error) throw new Error(error.message);
    }

    const subtotal = finalLines.reduce(
      (sum, line) => sum + line.orderedQuantity * line.purchasePrice,
      0,
    );

    const update: Record<string, unknown> = {
      subtotal,
      vat: subtotal * 0.21,
      total: subtotal * 1.21,
      updated_at: new Date().toISOString(),
    };
    if ("expectedDeliveryDate" in body) update.expected_delivery_date = body.expectedDeliveryDate || null;
    if ("notes" in body) update.notes = String(body.notes ?? "");
    if ("collectionCode" in body) update.collection_code = body.collectionCode || null;

    const { error: updateError } = await supabase
      .from("purchase_orders")
      .update(update)
      .eq("id", order.id);
    if (updateError) throw new Error(updateError.message);

    return NextResponse.json({ ok: true, id: order.id, status: order.status });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Inkooporder aanpassen mislukt." },
      { status: 500 },
    );
  }
}
