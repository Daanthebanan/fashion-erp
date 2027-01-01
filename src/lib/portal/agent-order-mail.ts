import { getAdminClient } from "@/lib/supabase/admin";
import { orderNotificationAddress } from "@/lib/portal/order-mail";
import { sendCustomerOrderConfirmation } from "@/lib/portal/customer-order-mail";

type Row = Record<string, unknown>;

const SIGNATURE_PATTERN = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;

/** Is dit een geldige handtekening zoals het tekenvak die aanlevert? */
export function validSignature(input: Row) {
  const signerName = String(input.signerName ?? "").trim().slice(0, 120);
  const signature = String(input.signatureImage ?? input.signature ?? "");
  const ok =
    Boolean(signerName) &&
    SIGNATURE_PATTERN.test(signature) &&
    signature.length <= 300_000 &&
    input.termsAccepted === true;
  return ok ? { signerName, signature } : null;
}

/**
 * Bevestiging van een door een agent geplaatste order, in de stijl van het
 * bedrijf en met de handtekening van de klant: aan de klant, in cc aan het
 * bedrijf (bijv. sales@…) en aan de agent. Gooit nooit; een mislukte mail
 * mag het plaatsen niet tegenhouden.
 */
export async function sendAgentOrderConfirmation(options: {
  organizationId: string;
  orderId: string;
  agentEmail: string;
  agentName: string;
  origin: string;
  /** false = door de binnendienst laten tekenen (geen "Geplaatst via"). */
  viaAgent?: boolean;
}) {
  try {
    const admin = getAdminClient();
    const { data: order } = await admin
      .from("sales_orders")
      .select("id, order_number, customer_id, agency_id, requested_delivery_date, notes, subtotal, vat, total, profile, sales_order_lines(quantity, unit_price, discount_percentage, line_total, profile)")
      .eq("organization_id", options.organizationId)
      .eq("id", options.orderId)
      .maybeSingle();
    if (!order) return;
    const profile = (order.profile ?? {}) as Row;
    const signature = profile.signature as { name?: string; image?: string } | undefined;
    if (!signature?.image) return;

    const [{ data: customer }, { data: agency }] = await Promise.all([
      admin.from("customers").select("company_name, email, contact_person, language, profile").eq("id", order.customer_id).maybeSingle(),
      order.agency_id
        ? admin.from("sales_agencies").select("name").eq("id", order.agency_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    const customerProfile = ((customer?.profile ?? {}) as Row) ?? {};
    // Orderadres van de klant (zoals op de order), anders het gewone e-mailadres.
    // Wie bestelde in de klantomgeving (als de order daarvandaan komt).
    const placedBy = String(profile.placedBy ?? "").trim();
    const to = String(
      profile.orderEmail || customerProfile.orderEmail || customer?.email || profile.email || placedBy || "",
    ).trim();
    const orderCc = String(profile.orderCc || customerProfile.orderCc || "").trim();

    const groups = new Map<string, { code: string; name: string; color: string; sizes: string[]; pieces: number; amount: number }>();
    for (const line of (order.sales_order_lines ?? []) as Row[]) {
      const lp = (line.profile ?? {}) as Row;
      const code = String(lp.productCode ?? "");
      const color = String(lp.color ?? "");
      const key = `${code}|${color}`;
      const group = groups.get(key) ?? { code, name: String(lp.productName ?? ""), color, sizes: [], pieces: 0, amount: 0 };
      const quantity = Number(line.quantity) || 0;
      group.sizes.push(`${String(lp.size ?? "")} ${quantity}`);
      group.pieces += quantity;
      group.amount += Number(line.line_total) || 0;
      groups.set(key, group);
    }
    const lines = [...groups.values()].map((group) => ({
      ...group,
      sizes: group.sizes.join(" · "),
      amount: Math.round(group.amount * 100) / 100,
    }));

    const company = await orderNotificationAddress(options.organizationId);
    const agentLabel =
      options.viaAgent === false
        ? ""
        : [options.agentName || options.agentEmail, agency?.name].filter(Boolean).join(", ");
    await sendCustomerOrderConfirmation({
      organizationId: options.organizationId,
      origin: options.origin,
      to,
      cc: company.to,
      replyTo: company.to,
      // De besteller uit de klantomgeving krijgt hem altijd, ook als er een ander klantadres is.
      ccExtra: [options.viaAgent === false ? "" : options.agentEmail, orderCc, placedBy],
      bcc: company.bcc,
      language: String(customer?.language ?? customerProfile.language ?? "").toLowerCase().startsWith("en") ? "en" : "nl",
      portalLink: false,
      placedVia: agentLabel,
      orderId: String(order.id),
      orderNumber: String(order.order_number ?? ""),
      customerName: String(customer?.company_name ?? profile.customerName ?? ""),
      fullName: String(signature.name ?? customer?.contact_person ?? ""),
      deliveryDate: String(order.requested_delivery_date ?? ""),
      pieces: lines.reduce((sum, line) => sum + line.pieces, 0),
      subtotal: Number(order.subtotal) || 0,
      shippingCosts: 0,
      vat: Number(order.vat) || 0,
      total: Number(order.total) || 0,
      notes: "",
      signedBy: String(signature.name ?? ""),
      signature: signature.image,
      lines,
    });
  } catch {
    // Order is geplaatst; de mail kan later opnieuw.
  }
}
