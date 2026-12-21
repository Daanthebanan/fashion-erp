import { NextResponse } from "next/server";
import { AccessError, getAccess, requireInternal } from "@/lib/auth/access";

export const dynamic = "force-dynamic";

type Row = Record<string, unknown>;
const rec = (value: unknown): Row =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : {};
const num = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);

/**
 * Leveringen (pakbonnen) waarvoor nog geen factuur in Stitch is gemaakt.
 * Ophea factureert per verzending vanuit Stitch en boekt de factuur daarna
 * handmatig in Exact.
 */
export async function GET() {
  try {
    const access = await getAccess();
    requireInternal(access);

    const { data, error } = await access.supabase
      .from("sales_deliveries")
      .select(
        "id, delivery_number, delivery_date, sales_order_id, sales_orders(id, order_number, order_date, customer_id, profile), sales_delivery_lines(id, sku, product_name, color, size, quantity, sales_order_lines(unit_price, discount_percentage, profile))",
      )
      .eq("organization_id", access.organizationId)
      .order("delivery_date", { ascending: true });

    if (error) throw new AccessError(error.message, 500);

    const { data: invoiceRows, error: invoiceError } = await access.supabase
      .from("invoices")
      .select("profile")
      .eq("organization_id", access.organizationId);
    if (invoiceError) throw new AccessError(invoiceError.message, 500);
    const invoicedDeliveryIds = new Set(
      ((invoiceRows ?? []) as Row[])
        .map((invoice) => String(rec(invoice.profile).deliveryId ?? ""))
        .filter(Boolean),
    );

    const deliveries = ((data ?? []) as Row[])
      .map((delivery) => {
        const order = rec(delivery.sales_orders);
        const profile = rec(order.profile);
        const invoiced = invoicedDeliveryIds.has(String(delivery.id));
        const lines = (Array.isArray(delivery.sales_delivery_lines) ? delivery.sales_delivery_lines : []).map(
          (raw) => {
            const line = rec(raw);
            const orderLine = rec(line.sales_order_lines);
            const lineProfile = rec(orderLine.profile);
            const quantity = num(line.quantity);
            const unitPrice = num(orderLine.unit_price);
            const discount = num(orderLine.discount_percentage);
            return {
              productCode: String(lineProfile.productCode ?? "").split("-")[0],
              productName: String(line.product_name || lineProfile.productName || ""),
              color: String(line.color ?? lineProfile.color ?? ""),
              size: String(line.size ?? lineProfile.size ?? ""),
              sku: String(line.sku ?? ""),
              quantity,
              unitPrice,
              discountPercentage: discount,
              total: quantity * unitPrice * (1 - discount / 100),
            };
          },
        );
        return {
          id: String(delivery.id),
          deliveryNumber: String(delivery.delivery_number ?? ""),
          deliveryDate: String(delivery.delivery_date ?? ""),
          orderId: String(order.id ?? delivery.sales_order_id ?? ""),
          orderNumber: String(order.order_number ?? ""),
          orderDate: String(order.order_date ?? ""),
          customerId: String(profile.customerId ?? order.customer_id ?? ""),
          customerName: String(profile.customerName ?? ""),
          customerNumber: String(profile.customerNumber ?? ""),
          invoiceEmail: String(profile.invoiceEmail || profile.email || ""),
          paymentDays: num(profile.paymentDays) || 30,
          orderDiscountPercentage: num(profile.discountPercentage),
          invoicedAt: invoiced ? "invoice" : null,
          quantity: lines.reduce((sum, line) => sum + line.quantity, 0),
          // Zelfde bedrag als op de factuur: na de orderkorting, excl. btw.
          subtotal:
            lines.reduce((sum, line) => sum + line.total, 0) *
            (1 - num(profile.discountPercentage) / 100),
          lines,
        };
      })
      .filter((delivery) => !delivery.invoicedAt);

    return NextResponse.json(deliveries);
  } catch (error) {
    const status = error instanceof AccessError ? error.status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Leveringen ophalen mislukt." },
      { status },
    );
  }
}
