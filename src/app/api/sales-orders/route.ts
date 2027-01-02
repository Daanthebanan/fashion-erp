import { NextResponse } from "next/server";
import { sendAgentOrderConfirmation, validSignature } from "@/lib/portal/agent-order-mail";
import { acceptSalesTerms } from "@/lib/legal/sales-terms-server";
import { appOrigin } from "@/lib/portal/manage";
import { createClient } from "@/lib/supabase/server";
import { AccessError, getAccess, requireAgency } from "@/lib/auth/access";

class ApiError extends Error { constructor(message: string, public status = 500) { super(message); } }
type Row = Record<string, unknown>;
const rec = (v: unknown): Row => v && typeof v === "object" ? v as Row : {};
const num = (v: unknown) => Number.isFinite(Number(v)) ? Number(v) : 0;

async function context() {
  try {
    const access = await getAccess();
    requireAgency(access);
    return { ...access, user: { id: access.userId } };
  } catch (error) {
    if (error instanceof AccessError) throw new ApiError(error.message, error.status);
    throw error;
  }
}

function lineFromRow(row: Row) {
  const p = rec(row.profile);
  return { ...p, id: String(row.id ?? ""), variantId: String(row.variant_id ?? p.variantId ?? ""), quantity: num(row.quantity), deliveredQuantity: num(row.delivered_quantity), reservedQuantity: num(row.reserved_quantity), unitPrice: num(row.unit_price), discountPercentage: num(row.discount_percentage) };
}
function orderFromRow(row: Row) {
  const p = rec(row.profile);
  const lines = Array.isArray(row.sales_order_lines) ? (row.sales_order_lines as Row[]).map(lineFromRow) : [];
  return { ...p, id: String(row.id ?? ""), orderNumber: String(row.order_number ?? ""), customerId: String(p.customerId ?? row.customer_id ?? ""), orderDate: String(row.order_date ?? ""), requestedDeliveryDate: String(row.requested_delivery_date ?? ""), status: String(row.status ?? "Concept"), notes: String(row.notes ?? ""), lines, createdAt: String(row.created_at ?? ""), updatedAt: String(row.updated_at ?? ""), createdBy: String(row.created_by ?? ""), agencyId: row.agency_id ? String(row.agency_id) : null, submittedAt: row.submitted_at ? String(row.submitted_at) : null };
}
const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
async function resolveCustomerId(supabase: Awaited<ReturnType<typeof createClient>>, organizationId: string, suppliedId: string) {
  let query = supabase.from("customers").select("id").eq("organization_id", organizationId);
  query = isUuid(suppliedId) ? query.or(`id.eq.${suppliedId},legacy_id.eq.${suppliedId}`) : query.eq("legacy_id", suppliedId);
  const { data } = await query.limit(1).maybeSingle();
  if (!data?.id) throw new ApiError("De geselecteerde klant bestaat niet in Supabase.", 400);
  return String(data.id);
}
async function resolveVariantId(
  supabase: Awaited<ReturnType<typeof createClient>>,
  organizationId: string,
  suppliedId: string,
  profile?: Row,
) {
  let query = supabase
    .from("product_variants")
    .select("id")
    .eq("organization_id", organizationId);

  query = isUuid(suppliedId)
    ? query.or(`id.eq.${suppliedId},legacy_id.eq.${suppliedId}`)
    : query.eq("legacy_id", suppliedId);

  let { data } = await query.limit(1).maybeSingle();

  if (!data?.id && profile?.sku) {
    const fallback = await supabase
      .from("product_variants")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("sku", String(profile.sku))
      .eq("color", String(profile.color ?? ""))
      .eq("size", String(profile.size ?? ""))
      .limit(1)
      .maybeSingle();

    data = fallback.data;
  }

  if (!data?.id) {
    throw new ApiError(
      `Artikelvariant ${suppliedId} bestaat niet in Supabase.`,
      400,
    );
  }

  return String(data.id);
}

// Ordernummer over alle orders heen; een agent ziet maar een deel van de
// orders, dus het nummer komt uit een databasefunctie. Zolang die functie er
// nog niet is, valt dit terug op de oude telling.
async function nextOrderNumber(supabase: Awaited<ReturnType<typeof createClient>>, organizationId: string) {
  const { data, error } = await supabase.rpc("next_sales_order_number", { p_organization_id: organizationId });
  if (!error && typeof data === "string" && data) return data;
  const year = new Date().getFullYear();
  const { data: latest } = await supabase.from("sales_orders").select("order_number").eq("organization_id", organizationId).like("order_number", `V${year}-%`).order("order_number", { ascending: false }).limit(1).maybeSingle();
  const sequence = Number(String(latest?.order_number ?? "").split("-")[1] ?? 0) + 1;
  return `V${year}-${String(sequence).padStart(5, "0")}`;
}

function response(error: unknown) { const e = error instanceof ApiError ? error : new ApiError(error instanceof Error ? error.message : "De verkooporderbewerking is mislukt."); return NextResponse.json({ error: e.message }, { status: e.status }); }

export async function GET() {
  try {
    const { supabase, organizationId, isAgent, agencyId } = await context();
    let query = supabase.from("sales_orders").select("*, sales_order_lines(*)").eq("organization_id", organizationId);
    // Een agent ziet alleen de orders van het eigen agentschap.
    if (isAgent) query = query.eq("agency_id", agencyId);
    const { data, error } = await query.order("created_at", { ascending: false });
    if (error) throw new ApiError(error.message);
    return NextResponse.json((data ?? []).map((r: Row) => orderFromRow(r)));
  } catch (e) { return response(e); }
}

export async function POST(request: Request) {
  try {
    const input = await request.json() as Row;
    const lines = Array.isArray(input.lines) ? input.lines as Row[] : [];
    if (!String(input.customerId ?? "") || !lines.length) throw new ApiError("Selecteer een klant en minimaal één artikelregel.", 400);
    const { supabase, organizationId, user, isAgent, agencyId } = await context();
    const customerId = await resolveCustomerId(supabase, organizationId, String(input.customerId));
    // De order wordt als concept aangemaakt en na de regels direct geplaatst.
    if (isAgent) input.status = "Concept";
    // Een agent laat de klant eerst tekenen en akkoord gaan met de voorwaarden.
    let signed: { signerName: string; signature: string } | null = null;
    if (isAgent) {
      signed = validSignature(input);
      if (!signed) throw new ApiError("Laat de klant tekenen en akkoord gaan met de verkoopvoorwaarden.", 400);
      const terms = await acceptSalesTerms(supabase, organizationId, input.termsVersionId);
      if (!terms.ok) throw new ApiError(terms.message, terms.reason === "changed" ? 409 : 400);
      const signedAt = new Date().toISOString();
      input.signature = { name: signed.signerName, image: signed.signature, signedAt };
      input.termsAcceptedAt = signedAt;
      Object.assign(input, terms.profile);
      delete input.signerName;
      delete input.signatureImage;
      delete input.termsAccepted;
    }
    // De order hoort bij het agentschap van de agent, of bij het agentschap
    // van de klant als de binnendienst de order invoert.
    let orderAgencyId: string | null = isAgent ? agencyId : null;
    if (!isAgent) {
      const { data: customerRow } = await supabase.from("customers").select("*").eq("id", customerId).maybeSingle();
      orderAgencyId = customerRow?.agency_id ? String(customerRow.agency_id) : null;
    }
    const orderNumber = await nextOrderNumber(supabase, organizationId);
    const subtotalBeforeDiscount = lines.reduce((t, l) => t + num(l.quantity) * num(l.unitPrice), 0);
    const discount = lines.reduce((t, l) => t + num(l.quantity) * num(l.unitPrice) * num(l.discountPercentage) / 100, 0);
    const subtotal = subtotalBeforeDiscount - discount; const vat = subtotal * .21;
    const now = new Date().toISOString();
    const profile = { ...input, orderNumber, orderDate: now.slice(0,10), createdAt: now, updatedAt: now };
    const { data: order, error } = await supabase.from("sales_orders").insert({ organization_id: organizationId, order_number: orderNumber, customer_id: customerId, order_date: now.slice(0,10), requested_delivery_date: String(input.requestedDeliveryDate ?? "") || null, status: String(input.status ?? "Concept") === "Concept" ? "Concept" : "Bevestigd", ...(orderAgencyId ? { agency_id: orderAgencyId } : {}), notes: String(input.notes ?? "") || null, subtotal, vat, total: subtotal + vat, created_by: user.id, profile }).select("*").single();
    if (error) throw new ApiError(error.message);
    const lineRows = [];
    for (const line of lines) {
      const variantId = await resolveVariantId(
        supabase,
        organizationId,
        String(line.variantId ?? ""),
        line,
      );
      const quantity = num(line.quantity); const unitPrice = num(line.unitPrice); const discountPercentage = num(line.discountPercentage);
      lineRows.push({ organization_id: organizationId, sales_order_id: order.id, variant_id: variantId, quantity, delivered_quantity: 0, reserved_quantity: 0, unit_price: unitPrice, discount_percentage: discountPercentage, line_total: quantity * unitPrice * (1 - discountPercentage / 100), profile: line });
    }
    const { error: lineError } = await supabase.from("sales_order_lines").insert(lineRows);
    if (lineError) { await supabase.from("sales_orders").delete().eq("id", order.id); throw new ApiError(lineError.message); }
    // Een agent plaatst direct een definitieve, bevestigde order; Ophea hoeft
    // niet meer te bevestigen en de agent kan daarna niets meer wijzigen.
    // (Pas na de regels, omdat regels alleen bij een nog niet geplaatste
    // order mogen worden toegevoegd.)
    if (isAgent) {
      const { error: submitError } = await supabase.rpc("agent_place_sales_order", { p_order_id: order.id });
      if (submitError) throw new ApiError(submitError.message);
      // Bevestiging met handtekening aan klant, bedrijf (cc) en agent (cc).
      const access = await getAccess();
      await sendAgentOrderConfirmation({
        organizationId,
        orderId: String(order.id),
        agentEmail: access.email,
        agentName: access.fullName,
        origin: await appOrigin(),
      });
    }
    const { data: complete, error: completeError } = await supabase.from("sales_orders").select("*, sales_order_lines(*)").eq("id", order.id).single();
    if (completeError) throw new ApiError(completeError.message);
    return NextResponse.json(orderFromRow(complete as Row), { status: 201 });
  } catch (e) { return response(e); }
}
