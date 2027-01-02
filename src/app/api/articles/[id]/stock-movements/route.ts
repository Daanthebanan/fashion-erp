import { NextResponse } from "next/server";
import { AccessError, getAccess, requireInternal } from "@/lib/auth/access";

export const dynamic = "force-dynamic";

type Row = Record<string, unknown>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Alle voorraadmutaties van één artikel (alle kleuren en maten), nieuwste
 * eerst. Artikel, varianten en mutaties worden gefilterd op de actieve
 * organisatie; verwijzingen naar orders en ontvangsten worden leesbaar
 * gemaakt (ordernummer, ontvangstnummer) in plaats van kale id's.
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const access = await getAccess();
    requireInternal(access);
    const { supabase, organizationId } = access;
    const decodedId = decodeURIComponent(id);

    let productQuery = supabase.from("products").select("id").eq("organization_id", organizationId);
    productQuery = UUID.test(decodedId)
      ? productQuery.or(`id.eq.${decodedId},legacy_id.eq.${decodedId}`)
      : productQuery.eq("legacy_id", decodedId);
    const { data: product, error: productError } = await productQuery.maybeSingle();
    if (productError) throw new AccessError(productError.message, 500);
    if (!product) throw new AccessError("Artikel niet gevonden.", 404);

    const { data: variants, error: variantError } = await supabase
      .from("product_variants")
      .select("id, color, size")
      .eq("organization_id", organizationId)
      .eq("product_id", product.id);
    if (variantError) throw new AccessError(variantError.message, 500);

    const variantById = new Map((variants ?? []).map((variant: Row) => [String(variant.id), variant]));
    if (!variantById.size) return NextResponse.json([]);

    const { data: movements, error: movementError } = await supabase
      .from("inventory_movements")
      .select("id, variant_id, location_id, movement_type, quantity, reference_type, reference_id, notes, created_at")
      .eq("organization_id", organizationId)
      .in("variant_id", [...variantById.keys()])
      .order("created_at", { ascending: false })
      .limit(2000);
    if (movementError) throw new AccessError(movementError.message, 500);

    const rows = (movements ?? []) as Row[];
    const idsOf = (type: string) => [
      ...new Set(
        rows.filter((row) => row.reference_type === type && row.reference_id).map((row) => String(row.reference_id)),
      ),
    ];
    const locationIds = [...new Set(rows.map((row) => String(row.location_id ?? "")).filter(Boolean))];
    const orderIds = idsOf("SALES_ORDER");
    const receiptIds = idsOf("PURCHASE_RECEIPT");

    const [locations, orders, receipts] = await Promise.all([
      locationIds.length
        ? supabase.from("stock_locations").select("id, name").eq("organization_id", organizationId).in("id", locationIds)
        : Promise.resolve({ data: [] as Row[] }),
      orderIds.length
        ? supabase
            .from("sales_orders")
            .select("id, order_number")
            .eq("organization_id", organizationId)
            .in("id", orderIds)
        : Promise.resolve({ data: [] as Row[] }),
      receiptIds.length
        ? supabase
            .from("purchase_receipts")
            .select("id, receipt_number, purchase_order_id")
            .eq("organization_id", organizationId)
            .in("id", receiptIds)
        : Promise.resolve({ data: [] as Row[] }),
    ]);

    const locationName = new Map(((locations.data ?? []) as Row[]).map((row) => [String(row.id), String(row.name ?? "")]));
    const orderById = new Map(((orders.data ?? []) as Row[]).map((row) => [String(row.id), row]));
    const receiptById = new Map(((receipts.data ?? []) as Row[]).map((row) => [String(row.id), row]));

    const result = rows.map((row) => {
      const variant = variantById.get(String(row.variant_id)) ?? {};
      let reference: { label: string; href: string | null } | null = null;
      const refId = String(row.reference_id ?? "");
      if (row.reference_type === "SALES_ORDER" && orderById.has(refId)) {
        reference = { label: `Order ${orderById.get(refId)?.order_number}`, href: `/verkoop/${refId}` };
      } else if (row.reference_type === "PURCHASE_RECEIPT" && receiptById.has(refId)) {
        const receipt = receiptById.get(refId) ?? {};
        reference = {
          label: `Ontvangst ${receipt.receipt_number}`,
          href: receipt.purchase_order_id ? `/inkoop/${receipt.purchase_order_id}` : null,
        };
      }
      return {
        id: String(row.id),
        createdAt: String(row.created_at),
        movementType: String(row.movement_type ?? ""),
        quantity: Number(row.quantity) || 0,
        color: String(variant.color ?? ""),
        size: String(variant.size ?? ""),
        location: locationName.get(String(row.location_id ?? "")) ?? "",
        reference,
        notes: row.notes ? String(row.notes) : "",
      };
    });

    return NextResponse.json(result);
  } catch (error) {
    const status = error instanceof AccessError ? error.status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Voorraadmutaties laden mislukt." },
      { status },
    );
  }
}
