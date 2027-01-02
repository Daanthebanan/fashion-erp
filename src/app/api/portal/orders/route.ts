import { NextResponse } from "next/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { loadPricingData } from "@/lib/pricing/server";
import { resolveSalesPriceWith, safeMoney } from "@/lib/pricing/resolve";
import { isAllowedDeliveryDate } from "@/lib/portal/delivery-date";
import { orderNotificationAddress } from "@/lib/portal/order-mail";
import { sendCustomerOrderConfirmation } from "@/lib/portal/customer-order-mail";
import { acceptSalesTerms } from "@/lib/legal/sales-terms-server";
import { appOrigin } from "@/lib/portal/manage";
import {
  getPortalContext,
  loadPortalCatalog,
  loadPortalProfile,
  saveMarketingOptIn,
  type PortalMembership,
} from "@/lib/portal/server";

export const dynamic = "force-dynamic";

type Row = Record<string, unknown>;

function fail(status: number, error: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error, ...extra }, { status });
}

/**
 * Een klant plaatst een order vanuit de klantomgeving.
 *
 * Alles wordt hier op de server opnieuw bepaald en gecontroleerd; uit de
 * browser komen alleen varianten, aantallen, leverdatum en opmerking:
 * - de klant komt uit de inlog (niet uit de aanvraag);
 * - alleen artikelen, kleuren en maten die in de collectie van deze klant staan;
 * - per variant niet meer dan er echt vrij is (zonder het echte aantal te noemen);
 * - prijzen opnieuw berekend (prijslijst, klantafspraak, staffel, actie);
 * - leverdatum minstens 4 werkdagen vooruit, zonder weekend en feestdagen;
 * - verzendkosten volgens de instellingen van het bedrijf.
 * De order komt in STiTch als Bevestigd; daarmee telt hij meteen mee in
 * open-to-buy, zodat niemand anders dezelfde stuks kan bestellen.
 */
export async function POST(request: Request) {
  const context = await getPortalContext();
  if (!context.active) return fail(403, "Dit account heeft geen toegang tot een klantomgeving.");
  const portal = context as typeof context & { active: PortalMembership };
  const organizationId = portal.active.organizationId;

  const body = (await request.json().catch(() => null)) as Row | null;
  const requested = Array.isArray(body?.lines) ? (body.lines as Row[]) : [];
  const deliveryDate = String(body?.deliveryDate ?? "");
  const notes = String(body?.notes ?? "").trim().slice(0, 1000);

  const quantities = new Map<string, number>();
  for (const line of requested) {
    const variantId = String(line.variantId ?? "");
    const quantity = Math.floor(Number(line.quantity));
    if (!variantId || !Number.isFinite(quantity) || quantity <= 0) continue;
    quantities.set(variantId, (quantities.get(variantId) ?? 0) + quantity);
  }
  if (!quantities.size) return fail(400, "empty");
  if (quantities.size > 500) return fail(400, "tooMany");
  if (!isAllowedDeliveryDate(deliveryDate)) return fail(400, "deliveryDate");
  // Zonder akkoord op de algemene verkoopvoorwaarden geen order.
  if (body?.termsAccepted !== true) return fail(400, "terms");
  const marketingOptIn = body?.marketingOptIn === true;
  // Digitale handtekening: naam + getekende handtekening (PNG), verplicht.
  const signerName = String(body?.signerName ?? "").trim().slice(0, 120);
  const signature = String(body?.signature ?? "");
  if (
    !signerName ||
    !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(signature) ||
    signature.length > 300_000
  ) {
    return fail(400, "signature");
  }

  const terms = await acceptSalesTerms(getAdminClient(), organizationId, body?.termsVersionId);
  if (!terms.ok) return fail(terms.reason === "changed" ? 409 : 400, terms.reason === "changed" ? "termsChanged" : "termsMissing");

  const profile = await loadPortalProfile(portal);
  const catalog = await loadPortalCatalog(portal, profile);

  // Alleen wat in de collectie van deze klant staat.
  const known = new Map<
    string,
    { productId: string; code: string; name: string; color: string; size: string; rrp: number }
  >();
  for (const article of catalog) {
    for (const variant of article.variants) {
      known.set(variant.id, {
        productId: article.id,
        code: article.code,
        name: article.name,
        color: variant.color,
        size: variant.size,
        rrp: article.recommendedRetailPrice,
      });
    }
  }
  const unknown = [...quantities.keys()].filter((id) => !known.has(id));
  if (unknown.length) return fail(400, "unavailable", { variantIds: unknown });

  const admin = getAdminClient();
  const variantIds = [...quantities.keys()];

  // Echt vrij aantal: ingekocht min al verkocht (zoals open-to-buy).
  const [{ data: purchasedRows }, { data: soldRows }, { data: variantRows }] = await Promise.all([
    admin
      .from("purchase_order_lines")
      .select("variant_id, ordered_quantity, received_quantity, purchase_orders!inner(organization_id, status, expected_delivery_date)")
      .in("variant_id", variantIds)
      .eq("purchase_orders.organization_id", organizationId)
      .not("purchase_orders.status", "in", "(Geannuleerd,Concept)"),
    admin
      .from("sales_order_lines")
      .select("variant_id, quantity, sales_orders!inner(organization_id, status)")
      .in("variant_id", variantIds)
      .eq("sales_orders.organization_id", organizationId)
      .not("sales_orders.status", "in", "(Concept,Geannuleerd)"),
    admin.from("product_variants").select("id, sku, product_id, profile").in("id", variantIds),
  ]);

  const free = new Map<string, number>();
  // Zelfde regel als de collectie: wat binnen is, plus wat besteld is met een
  // verwachte leverdatum (pre-order). Concept-inkoop telt niet mee.
  for (const row of (purchasedRows ?? []) as Row[]) {
    const id = String(row.variant_id);
    const order = (Array.isArray(row.purchase_orders) ? row.purchase_orders[0] : row.purchase_orders) as Row | null;
    const received = Number(row.received_quantity || 0);
    const incoming =
      order && String(order.status) !== "Ontvangen" && order.expected_delivery_date
        ? Math.max(Number(row.ordered_quantity || 0) - received, 0)
        : 0;
    free.set(id, (free.get(id) ?? 0) + received + incoming);
  }
  for (const row of (soldRows ?? []) as Row[]) {
    const id = String(row.variant_id);
    free.set(id, (free.get(id) ?? 0) - Number(row.quantity || 0));
  }
  const tooMuch = variantIds.filter((id) => (quantities.get(id) ?? 0) > Math.max(0, free.get(id) ?? 0));
  if (tooMuch.length) return fail(409, "notEnough", { variantIds: tooMuch });

  // Prijzen opnieuw berekenen, met het echte aantal (voor staffels).
  const pricing = await loadPricingData(admin, organizationId);
  const discount = Number(profile.customer.discountPercentage) || 0;
  const today = new Date().toISOString().slice(0, 10);
  const { data: productRows } = await admin
    .from("products")
    .select("id, sales_price, profile")
    .in("id", [...new Set(variantIds.map((id) => known.get(id)!.productId))]);
  const productById = new Map(((productRows ?? []) as Row[]).map((row) => [String(row.id), row]));
  const variantById = new Map(((variantRows ?? []) as Row[]).map((row) => [String(row.id), row]));

  const basePriceOf = (variantId: string) => {
    const variant = variantById.get(variantId);
    const product = productById.get(known.get(variantId)!.productId);
    const variantPrice = Number((variant?.profile as Row | null)?.wholesalePrice);
    if (Number.isFinite(variantPrice) && variantPrice > 0) return variantPrice;
    const productPrice = Number((product?.profile as Row | null)?.wholesalePrice);
    if (Number.isFinite(productPrice) && productPrice > 0) return productPrice;
    return Number(product?.sales_price) || 0;
  };

  const lines = variantIds.map((variantId) => {
    const info = known.get(variantId)!;
    const quantity = quantities.get(variantId)!;
    const unitPrice = safeMoney(
      resolveSalesPriceWith(pricing, {
        basePrice: basePriceOf(variantId),
        customerId: profile.customer.pricingId,
        priceListId: profile.customer.priceListId,
        productId: info.productId,
        variantId,
        quantity,
        orderDate: today,
      }).unitPrice,
    );
    return { variantId, quantity, unitPrice, info };
  });

  const subtotal = safeMoney(
    lines.reduce((sum, line) => sum + line.quantity * line.unitPrice * (1 - discount / 100), 0),
  );
  const shippingCosts =
    subtotal >= profile.settings.shippingFreeFrom ? 0 : safeMoney(profile.settings.shippingCosts);
  const vat = safeMoney((subtotal + shippingCosts) * 0.21);
  const total = safeMoney(subtotal + shippingCosts + vat);

  // Klantgegevens voor de order, zoals het ordervenster van STiTch ze vult.
  const { data: customerRow } = await admin
    .from("customers")
    .select("*")
    .eq("id", profile.customer.id)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (!customerRow) return fail(403, "Klant niet gevonden.");
  const customerProfile = ((customerRow.profile ?? {}) as Row) ?? {};

  // Ordernummer: V<jaar>-00001, doorlopend over alle orders van het bedrijf.
  const year = new Date().getFullYear();
  const { data: latest } = await admin
    .from("sales_orders")
    .select("order_number")
    .eq("organization_id", organizationId)
    .like("order_number", `V${year}-%`)
    .order("order_number", { ascending: false })
    .limit(1)
    .maybeSingle();
  const sequence = Number(String(latest?.order_number ?? "").split("-")[1] ?? 0) + 1;
  const orderNumber = `V${year}-${String(sequence).padStart(5, "0")}`;

  const now = new Date().toISOString();
  const placedBy = context.email;
  const orderNotes = [
    "Geplaatst via de klantomgeving" + (placedBy ? ` door ${placedBy}` : "") + ".",
    shippingCosts > 0
      ? `Verzendkosten € ${shippingCosts.toFixed(2).replace(".", ",")} (order onder € ${profile.settings.shippingFreeFrom.toFixed(2).replace(".", ",")}).`
      : "",
    notes ? `Opmerking klant: ${notes}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const orderProfile = {
    customerId: String(customerRow.legacy_id ?? customerRow.id),
    customerNumber: String(customerRow.customer_number ?? ""),
    customerName: String(customerRow.company_name ?? ""),
    contactPerson: String(customerRow.contact_person ?? ""),
    email: String(customerRow.email ?? ""),
    invoiceEmail: String(customerProfile.invoiceEmail ?? customerRow.email ?? ""),
    invoiceCc: String(customerProfile.invoiceCc ?? ""),
    orderEmail: String(customerProfile.orderEmail ?? customerRow.email ?? ""),
    orderCc: String(customerProfile.orderCc ?? ""),
    deliveryEmail: String(customerProfile.deliveryEmail ?? customerRow.email ?? ""),
    deliveryCc: String(customerProfile.deliveryCc ?? ""),
    city: String(customerRow.city ?? ""),
    paymentDays: Number(customerRow.payment_days ?? 30),
    paymentDiscountPercentage: Number(customerProfile.paymentDiscountPercentage ?? 0) || 0,
    paymentDiscountDays: Number(customerProfile.paymentDiscountDays ?? 0) || 0,
    discountPercentage: discount,
    requestedDeliveryDate: deliveryDate,
    status: "Bevestigd",
    notes: orderNotes,
    orderNumber,
    orderDate: today,
    createdAt: now,
    updatedAt: now,
    source: "klantomgeving",
    placedBy,
    termsAcceptedAt: now,
    signature: { name: signerName, image: signature, signedAt: now },
    ...terms.profile,
    shippingCosts,
  };

  const { data: order, error: orderError } = await admin
    .from("sales_orders")
    .insert({
      organization_id: organizationId,
      order_number: orderNumber,
      customer_id: profile.customer.id,
      order_date: today,
      requested_delivery_date: deliveryDate,
      status: "Bevestigd",
      ...(customerRow.agency_id ? { agency_id: customerRow.agency_id } : {}),
      notes: orderNotes,
      subtotal,
      vat,
      total,
      created_by: context.userId,
      submitted_at: now,
      profile: orderProfile,
    })
    .select("id, order_number")
    .single();

  if (orderError || !order) {
    return fail(500, "Order plaatsen is niet gelukt. Probeer het opnieuw.");
  }

  const lineRows = lines.map((line) => {
    const variant = variantById.get(line.variantId);
    const lineProfile = {
      productId: line.info.productId,
      productCode: line.info.code,
      productName: line.info.name,
      variantId: line.variantId,
      sku: String(variant?.sku ?? ""),
      color: line.info.color,
      size: line.info.size,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      recommendedRetailPrice: line.info.rrp,
      discountPercentage: discount,
    };
    return {
      organization_id: organizationId,
      sales_order_id: order.id,
      variant_id: line.variantId,
      quantity: line.quantity,
      delivered_quantity: 0,
      reserved_quantity: 0,
      unit_price: line.unitPrice,
      discount_percentage: discount,
      line_total: safeMoney(line.quantity * line.unitPrice * (1 - discount / 100)),
      profile: lineProfile,
    };
  });

  const { error: lineError } = await admin.from("sales_order_lines").insert(lineRows);
  if (lineError) {
    // Geen halve order achterlaten.
    await admin.from("sales_orders").delete().eq("id", order.id);
    return fail(500, "Order plaatsen is niet gelukt. Probeer het opnieuw.");
  }

  // Aangevinkt bij bestellen: toestemming voor mails over collecties en acties.
  if (marketingOptIn) await saveMarketingOptIn(portal, true);

  // Per artikel en kleur, voor de mails.
  const mailLines = [
    ...lines
      .reduce((groups, line) => {
        const key = `${line.info.code}|${line.info.color}`;
        const group = groups.get(key) ?? {
          code: line.info.code,
          name: line.info.name,
          color: line.info.color,
          sizes: [] as string[],
          pieces: 0,
          amount: 0,
        };
        group.sizes.push(`${line.info.size} ${line.quantity}`);
        group.pieces += line.quantity;
        group.amount += line.quantity * line.unitPrice * (1 - discount / 100);
        groups.set(key, group);
        return groups;
      }, new Map<string, { code: string; name: string; color: string; sizes: string[]; pieces: number; amount: number }>())
      .values(),
  ].map((group) => ({ ...group, sizes: group.sizes.join(" · "), amount: safeMoney(group.amount) }));
  const pieces = lines.reduce((sum, line) => sum + line.quantity, 0);
  const origin = await appOrigin();

  // Eén bevestiging in de stijl van het bedrijf, met handtekening: aan de
  // besteller en in cc aan het bedrijf (bijv. sales@…). Een mislukte mail mag
  // de order niet tegenhouden; de order staat ook bij "Te doen" in STiTch.
  try {
    const company = await orderNotificationAddress(organizationId);
    await sendCustomerOrderConfirmation({
      organizationId,
      origin,
      to: placedBy ?? "",
      cc: company.to,
      replyTo: company.to,
      bcc: company.bcc,
      language: context.language,
      orderId: order.id,
      orderNumber: order.order_number,
      customerName: String(customerRow.company_name ?? ""),
      fullName: signerName,
      deliveryDate,
      pieces,
      subtotal,
      shippingCosts,
      vat,
      total,
      notes: notes ?? "",
      signedBy: signerName,
      signature,
      lines: mailLines,
    });
  } catch {
    // Order staat er; hij staat in elk geval bij "Te doen".
  }

  return NextResponse.json({ ok: true, orderId: order.id, orderNumber: order.order_number });
}
