import { NextResponse } from "next/server";
import { AccessError, getAccess, requireInternal } from "@/lib/auth/access";
import { claimNextNumberServer } from "@/lib/number-series-server";
import { resolveSalesVat, type VatCode } from "@/lib/vat-engine";

export const dynamic = "force-dynamic";

type Row = Record<string, unknown>;
const rec = (value: unknown): Row =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : {};
const num = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const round2 = (value: number) => Math.round(value * 100) / 100;

function addDays(date: string, days: number) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/**
 * Maakt een conceptfactuur voor één levering (pakbon): alleen de artikelen
 * en aantallen die bij die zending zijn verstuurd, met de prijzen en
 * kortingen van de verkooporder, btw volgens het land en btw-nummer van de
 * klant en de betaaltermijn van de order. Ophea verstuurt de factuur vanuit
 * Stitch en boekt hem daarna handmatig in Exact.
 */
export async function POST(request: Request) {
  try {
    const body = rec(await request.json().catch(() => ({})));
    const deliveryId = String(body.deliveryId ?? "");
    if (!deliveryId) throw new AccessError("Levering ontbreekt.", 400);

    const access = await getAccess();
    requireInternal(access);
    const { supabase, organizationId } = access;

    const { data: delivery, error: deliveryError } = await supabase
      .from("sales_deliveries")
      .select(
        "id, delivery_number, delivery_date, sales_order_id, sales_delivery_lines(id, quantity, variant_id, sku, product_name, color, size, sales_order_lines(id, unit_price, discount_percentage, profile))",
      )
      .eq("organization_id", organizationId)
      .eq("id", deliveryId)
      .maybeSingle();

    if (deliveryError) throw new AccessError(deliveryError.message, 500);
    if (!delivery) throw new AccessError("Levering niet gevonden.", 404);

    // Eén factuur per levering.
    const { data: existing } = await supabase
      .from("invoices")
      .select("id, invoice_number")
      .eq("organization_id", organizationId)
      .contains("profile", { deliveryId })
      .maybeSingle();
    if (existing) {
      return NextResponse.json(
        { error: `Voor deze levering bestaat al factuur ${existing.invoice_number}.`, invoiceId: existing.id },
        { status: 409 },
      );
    }

    const { data: order, error: orderError } = await supabase
      .from("sales_orders")
      .select("id, order_number, customer_id, profile")
      .eq("organization_id", organizationId)
      .eq("id", delivery.sales_order_id)
      .single();
    if (orderError) throw new AccessError(orderError.message, 500);
    const orderProfile = rec(order.profile);

    const { data: customer, error: customerError } = await supabase
      .from("customers")
      .select("*")
      .eq("organization_id", organizationId)
      .eq("id", order.customer_id)
      .maybeSingle();
    if (customerError) throw new AccessError(customerError.message, 500);
    const customerRow = rec(customer);
    const customerProfile = rec(customerRow.profile);
    const country = String(customerProfile.country ?? customerRow.country_code ?? "Nederland");
    const vatNumber = String(customerRow.vat_number ?? "");

    const deliveryLines = (Array.isArray(delivery.sales_delivery_lines) ? delivery.sales_delivery_lines : []) as Row[];
    if (deliveryLines.length === 0) throw new AccessError("Deze levering heeft geen regels.", 400);

    const variantIds = deliveryLines.map((line) => String(line.variant_id));
    const { data: variants } = await supabase
      .from("product_variants")
      .select("id, sku, color, color_code, size, product_id, products(id, name, product_code, vat_code)")
      .in("id", variantIds);
    const variantById = new Map(((variants ?? []) as Row[]).map((variant) => [String(variant.id), variant]));

    const orderDiscount = num(orderProfile.discountPercentage);
    let vatInvoiceText = "";
    let vatTotal = 0;

    const lines = deliveryLines.map((line) => {
      const orderLine = rec(line.sales_order_lines);
      const orderLineProfile = rec(orderLine.profile);
      const variant = rec(variantById.get(String(line.variant_id)));
      const product = rec(Array.isArray(variant.products) ? variant.products[0] : variant.products);
      const quantity = num(line.quantity);
      const unitPrice = num(orderLine.unit_price);
      const discount = num(orderLine.discount_percentage);
      const lineTotal = round2(quantity * unitPrice * (1 - discount / 100));
      const articleVatCode = (String(product.vat_code ?? "2V") || "2V") as VatCode;

      let vat;
      try {
        vat = resolveSalesVat(articleVatCode, {
          country,
          customerType: String(customerProfile.customerType ?? "Zakelijk") as never,
          vatNumber,
          vatNumberStatus: String(customerProfile.vatNumberStatus ?? "Niet gecontroleerd") as never,
          transactionNature: String(customerProfile.transactionNature ?? "Goederen") as never,
        });
      } catch (error) {
        throw new AccessError(
          `Btw kan niet worden bepaald voor ${String(customerRow.company_name ?? "deze klant")}: ${error instanceof Error ? error.message : "controleer land en btw-nummer van de klant"}`,
          400,
        );
      }
      if (vat.invoiceText) vatInvoiceText = vat.invoiceText;

      const lineAfterOrderDiscount = lineTotal * (1 - orderDiscount / 100);
      vatTotal += lineAfterOrderDiscount * (vat.percentage / 100);

      return {
        organization_id: organizationId,
        variant_id: line.variant_id,
        quantity,
        unit_price: unitPrice,
        discount_percentage: discount,
        line_total: lineTotal,
        profile: {
          productId: String(product.id ?? variant.product_id ?? ""),
          productCode: String(product.product_code ?? orderLineProfile.productCode ?? "").split("-")[0],
          productName: String(product.name ?? line.product_name ?? orderLineProfile.productName ?? ""),
          sku: String(variant.sku ?? line.sku ?? ""),
          color: String(variant.color ?? line.color ?? ""),
          colorCode: String(variant.color_code ?? ""),
          size: String(variant.size ?? line.size ?? ""),
          vatCode: vat.vatCode,
          vatRate: vat.percentage,
          salesOrderLineId: String(orderLine.id ?? ""),
          deliveryLineId: String(line.id ?? ""),
        },
      };
    });

    const subtotalBeforeDiscount = round2(lines.reduce((sum, line) => sum + line.line_total, 0));
    const discountAmount = round2(subtotalBeforeDiscount * (orderDiscount / 100));
    const subtotal = round2(subtotalBeforeDiscount - discountAmount);
    const vat = round2(vatTotal);
    const total = round2(subtotal + vat);

    const invoiceDate = new Date().toISOString().slice(0, 10);
    const paymentDays = num(orderProfile.paymentDays) || num(customerRow.payment_days) || 30;
    const invoiceNumber = await claimNextNumberServer("invoice");

    const { data: invoice, error: invoiceError } = await supabase
      .from("invoices")
      .insert({
        organization_id: organizationId,
        invoice_number: invoiceNumber,
        customer_id: order.customer_id,
        sales_order_id: order.id,
        invoice_date: invoiceDate,
        due_date: addDays(invoiceDate, paymentDays),
        status: "Concept",
        subtotal,
        vat,
        total,
        outstanding_amount: total,
        created_by: access.userId,
        profile: {
          deliveryId: delivery.id,
          deliveryNumber: delivery.delivery_number,
          deliveryDate: delivery.delivery_date,
          salesOrderNumber: order.order_number,
          customerName: String(customerRow.company_name ?? orderProfile.customerName ?? ""),
          customerNumber: String(customerRow.customer_number ?? orderProfile.customerNumber ?? ""),
          contactPerson: String(customerRow.contact_person ?? ""),
          email: String(customerProfile.invoiceEmail || customerRow.email || ""),
          address: String(customerRow.address ?? customerProfile.address ?? ""),
          postalCode: String(customerRow.postal_code ?? customerProfile.postalCode ?? ""),
          city: String(customerRow.city ?? ""),
          customerCountry: country,
          customerVatNumber: vatNumber,
          customerVatNumberStatus: String(customerProfile.vatNumberStatus ?? "Niet gecontroleerd"),
          vatInvoiceText,
          vatRate: lines[0]?.profile.vatRate ?? 21,
          paymentDays,
          subtotalBeforeDiscount,
          discountPercentage: orderDiscount,
          discountAmount,
          notes: String(body.notes ?? ""),
        },
      })
      .select("id, invoice_number")
      .single();
    if (invoiceError) throw new AccessError(invoiceError.message, 500);

    const { error: linesError } = await supabase
      .from("invoice_lines")
      .insert(lines.map((line) => ({ ...line, invoice_id: invoice.id })));
    if (linesError) {
      await supabase.from("invoices").delete().eq("id", invoice.id);
      throw new AccessError(linesError.message, 500);
    }

    return NextResponse.json({ id: invoice.id, invoiceNumber: invoice.invoice_number }, { status: 201 });
  } catch (error) {
    const status = error instanceof AccessError ? error.status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Factuur maken mislukt." },
      { status },
    );
  }
}
