import type { PortalLanguage } from "@/lib/portal/i18n";
import {
  escapeHtml,
  loadBranding,
  publicOrigin,
  resendConfig,
  senderAddress,
  signatureAttachment,
  SIGNATURE_CID,
  type Branding,
} from "@/lib/portal/account-mail";

/**
 * Orderbevestiging aan de klant die in de klantomgeving bestelt, in de stijl
 * van het bedrijf (zoals de uitnodigings- en wachtwoordmails).
 */

export type CustomerOrderMail = {
  orderId: string;
  orderNumber: string;
  customerName: string;
  fullName: string;
  deliveryDate: string;
  pieces: number;
  subtotal: number;
  shippingCosts: number;
  vat: number;
  total: number;
  notes: string;
  signedBy: string;
  /** PNG data-URL van de handtekening. */
  signature?: string;
  /** Geplaatst door een agent (naam agent en agentschap). */
  placedVia?: string;
  /** Knop naar de order in de klantomgeving (alleen als de klant daar toegang heeft). */
  portalLink?: boolean;
  lines: { code: string; name: string; color: string; sizes: string; pieces: number; amount: number }[];
};

const texts = {
  nl: {
    subject: (number: string, company: string) => `Bevestiging van je bestelling ${number} bij ${company}`,
    heading: "Bedankt voor je bestelling",
    greeting: (name: string) => (name ? `Beste ${name},` : "Beste,"),
    intro: (company: string) =>
      `We hebben je bestelling goed ontvangen. ${company} gaat ermee aan de slag; je ziet de status altijd in de klantomgeving.`,
    introAgent: (company: string) =>
      `Hierbij de bevestiging van je bestelling bij ${company}, zoals je die hebt ondertekend. ${company} gaat ermee aan de slag.`,
    placedVia: "Geplaatst via",
    button: "Bekijk je bestelling",
    order: "Bestelling",
    details: "Gegevens",
    overview: "Overzicht",
    customer: "Klant",
    deliveryDate: "Gewenste leverdatum",
    signedBy: "Ondertekend door",
    signature: "Handtekening",
    notes: "Opmerking",
    subtotal: "Subtotaal excl. btw",
    shipping: "Verzendkosten",
    free: "Gratis",
    vat: "Btw",
    total: "Totaal",
    pieces: "stuks",
    payment: "Je betaalt pas na ontvangst van de factuur, binnen je betalingstermijn.",
    footer: (company: string) => `Deze mail is verstuurd namens ${company} via STiTch Fashion ERP.`,
    locale: "nl-NL",
  },
  en: {
    subject: (number: string, company: string) => `Confirmation of your order ${number} with ${company}`,
    heading: "Thank you for your order",
    greeting: (name: string) => (name ? `Dear ${name},` : "Hello,"),
    intro: (company: string) =>
      `We have received your order. ${company} will get started on it; you can always follow the status in the customer portal.`,
    introAgent: (company: string) =>
      `Here is the confirmation of your order with ${company}, as you signed it. ${company} will get started on it.`,
    placedVia: "Placed via",
    button: "View your order",
    order: "Order",
    details: "Details",
    overview: "Summary",
    customer: "Customer",
    deliveryDate: "Requested delivery date",
    signedBy: "Signed by",
    signature: "Signature",
    notes: "Note",
    subtotal: "Subtotal excl. VAT",
    shipping: "Shipping",
    free: "Free",
    vat: "VAT",
    total: "Total",
    pieces: "pcs",
    payment: "You only pay after receiving the invoice, within your payment term.",
    footer: (company: string) => `This email was sent on behalf of ${company} via STiTch Fashion ERP.`,
    locale: "en-GB",
  },
};

export function renderCustomerOrderMail(
  options: CustomerOrderMail,
  branding: Branding,
  origin: string,
  language: PortalLanguage,
) {
  const t = texts[language];
  const company = branding.name;
  const money = (value: number) =>
    new Intl.NumberFormat(t.locale, { style: "currency", currency: "EUR" }).format(value);
  const date = (value: string) =>
    value
      ? new Intl.DateTimeFormat(t.locale, { day: "numeric", month: "long", year: "numeric" }).format(
          new Date(`${value.slice(0, 10)}T12:00:00`),
        )
      : "—";
  const link = `${origin}/portal/geschiedenis/order/${encodeURIComponent(options.orderId)}`;
  const logo =
    branding.hasLogo && branding.slug
      ? `<img src="${escapeHtml(`${publicOrigin(origin)}/api/portal/logo/${branding.slug}`)}" alt="${escapeHtml(company)}" height="56" style="height:56px;max-width:220px;display:inline-block;border:0;">`
      : `<span style="font-size:22px;letter-spacing:2px;color:#ffffff;">${escapeHtml(company.toUpperCase())}</span>`;
  const cell = "font-size:15px;line-height:1.5;";
  const h2 = "margin:0 0 14px;font-family:'Playfair Display',Georgia,'Times New Roman',serif;font-size:20px;font-weight:400;color:#111111;";
  const rule = `<tr><td style="padding:32px 0 0;"><div style="border-top:1px solid #e5e5e5;"></div></td></tr>`;

  const withLink = options.portalLink !== false;
  const intro = withLink ? t.intro(company) : t.introAgent(company);
  const facts: [string, string][] = [
    [t.customer, options.customerName],
    [t.deliveryDate, date(options.deliveryDate)],
  ];
  if (options.placedVia) facts.push([t.placedVia, options.placedVia]);
  if (options.signedBy) facts.push([t.signedBy, options.signedBy]);
  if (options.notes) facts.push([t.notes, options.notes]);
  const totals: [string, string][] = [
    [t.subtotal, money(options.subtotal)],
    [t.shipping, options.shippingCosts > 0 ? money(options.shippingCosts) : t.free],
    [t.vat, money(options.vat)],
  ];

  const html = `<!doctype html><html lang="${language}"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;600&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#333333;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f0ece4;"><tr><td style="height:44px;line-height:44px;font-size:1px;">&nbsp;</td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#000000;"><tr><td align="center" style="padding:20px 16px;">${logo}</td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;"><tr><td align="center" style="padding:40px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
<tr><td>
<p style="margin:0 0 8px;font-size:13px;letter-spacing:0.5px;text-transform:uppercase;color:#999999;">${escapeHtml(t.order)} ${escapeHtml(options.orderNumber)}</p>
<h1 style="margin:0 0 16px;font-family:'Playfair Display',Georgia,'Times New Roman',serif;font-size:28px;line-height:1.3;font-weight:400;color:#111111;">${escapeHtml(t.heading)}</h1>
<p style="margin:0 0 12px;font-size:16px;line-height:1.6;color:#777777;">${escapeHtml(t.greeting(options.fullName))}</p>
<p style="margin:0 0 28px;font-size:16px;line-height:1.6;color:#777777;">${escapeHtml(intro)}</p>
${withLink ? `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:4px;background:#111111;">
<a href="${escapeHtml(link)}" style="display:inline-block;padding:16px 28px;font-size:16px;color:#ffffff;text-decoration:none;">${escapeHtml(t.button)}</a>
</td></tr></table>` : ""}
</td></tr>
${rule}
<tr><td style="padding:24px 0 0;">
<h2 style="${h2}">${escapeHtml(t.details)}</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${facts
  .map(
    ([label, value]) =>
      `<tr><td style="${cell}padding:4px 0;color:#999999;width:42%;vertical-align:top;">${escapeHtml(label)}</td><td style="${cell}padding:4px 0;color:#333333;">${escapeHtml(value).replace(/\n/g, "<br>")}</td></tr>`,
  )
  .join("")}
</table>
${options.signature ? `<p style="margin:14px 0 4px;font-size:13px;color:#999999;">${escapeHtml(t.signature)}</p><img src="${SIGNATURE_CID}" alt="${escapeHtml(t.signature)}" width="240" style="display:block;width:240px;max-width:100%;height:auto;border:1px solid #eeeeee;border-radius:4px;">` : ""}
</td></tr>
${rule}
<tr><td style="padding:24px 0 0;">
<h2 style="${h2}">${escapeHtml(t.overview)}</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${options.lines
  .map(
    (line) => `<tr><td style="${cell}padding:10px 0;border-bottom:1px solid #f0f0f0;vertical-align:top;">
<span style="font-weight:600;color:#333333;">${escapeHtml(line.name)} × ${line.pieces}</span><br>
<span style="font-size:14px;color:#999999;">${escapeHtml(line.code)} · ${escapeHtml(line.color)}<br>${escapeHtml(line.sizes)}</span>
</td><td align="right" style="${cell}padding:10px 0;border-bottom:1px solid #f0f0f0;vertical-align:top;font-weight:600;white-space:nowrap;">${money(line.amount)}</td></tr>`,
  )
  .join("")}
</table></td></tr>
<tr><td style="padding:16px 0 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${totals
  .map(
    ([label, value]) =>
      `<tr><td style="${cell}padding:4px 0;color:#777777;">${escapeHtml(label)}</td><td align="right" style="${cell}padding:4px 0;color:#333333;">${escapeHtml(value)}</td></tr>`,
  )
  .join("")}
<tr><td style="padding:12px 0 0;font-size:16px;color:#777777;border-top:1px solid #e5e5e5;">${escapeHtml(t.total)} · ${options.pieces} ${escapeHtml(t.pieces)}</td><td align="right" style="padding:12px 0 0;font-size:22px;font-weight:600;color:#111111;border-top:1px solid #e5e5e5;">${money(options.total)}</td></tr>
</table>
<p style="margin:20px 0 0;font-size:14px;line-height:1.6;color:#999999;">${escapeHtml(t.payment)}</p>
</td></tr>
<tr><td style="padding:40px 0 0;"><div style="border-top:1px solid #e5e5e5;"></div></td></tr>
<tr><td style="padding:20px 0 0;font-size:13px;line-height:1.6;color:#999999;">${escapeHtml(t.footer(company))}</td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    `${t.order} ${options.orderNumber}`,
    t.greeting(options.fullName),
    "",
    intro,
    "",
    ...facts.map(([label, value]) => `${label}: ${value}`),
    "",
    ...options.lines.map((line) => `${line.name} (${line.code}, ${line.color}) × ${line.pieces}: ${line.sizes} · ${money(line.amount)}`),
    "",
    ...totals.map(([label, value]) => `${label}: ${value}`),
    `${t.total}: ${money(options.total)}`,
    "",
    t.payment,
    withLink ? `${t.button}: ${link}` : "",
    "",
    t.footer(company),
  ].join("\n");

  return { subject: t.subject(options.orderNumber, company), html, text };
}

/**
 * Eén en dezelfde bevestiging naar de besteller (aan) en het bedrijf (cc,
 * bijv. sales@…), zodat beide partijen precies hetzelfde bewijs hebben,
 * inclusief handtekening.
 */
export async function sendCustomerOrderConfirmation(
  options: CustomerOrderMail & {
    organizationId: string;
    origin: string;
    to: string;
    cc?: string;
    /** Extra cc, bijv. de agent die de order plaatste. */
    ccExtra?: string[];
    bcc?: string;
    /** Antwoorden op de bevestiging gaan hierheen (het orderadres, bijv. sales@). */
    replyTo?: string;
    language: PortalLanguage;
  },
): Promise<{ sent: boolean; reason?: string }> {
  const config = resendConfig();
  if (!config) return { sent: false, reason: "not_configured" };
  const to = options.to.includes("@") ? options.to : options.cc ?? "";
  if (!to.includes("@")) return { sent: false, reason: "no_recipient" };
  const ccList = [options.cc ?? "", ...(options.ccExtra ?? [])]
    .map((address) => address.trim())
    .filter((address, index, all) => address.includes("@") && address.toLowerCase() !== to.toLowerCase() && all.indexOf(address) === index);
  const cc = ccList.length ? ccList : undefined;
  const bcc = options.bcc && options.bcc.includes("@") ? [options.bcc] : undefined;
  const branding = await loadBranding(options.organizationId);
  const mail = renderCustomerOrderMail(options, branding, options.origin, options.language);
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: `${(branding.fromName || branding.name).replace(/[<>"]/g, "")} <${
        branding.fromAddress || senderAddress(config.address, branding.slug)
      }>`,
      reply_to: (options.replyTo && options.replyTo.includes("@") ? options.replyTo : branding.replyTo) || undefined,
      to: [to],
      cc,
      bcc,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      attachments: signatureAttachment(options.signature),
    }),
  });
  return response.ok ? { sent: true } : { sent: false, reason: `resend_${response.status}` };
}
