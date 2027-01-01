import { getAdminClient } from "@/lib/supabase/admin";
import { publicOrigin, signatureAttachment, SIGNATURE_CID } from "@/lib/portal/account-mail";

/**
 * Mail aan het bedrijf (Ophea, Dooruiter, …) zodra een klant in de
 * klantomgeving een order plaatst. Gaat naar het e-mailadres uit
 * Instellingen → Bedrijfsgegevens. Zonder Resend (RESEND_API_KEY en een
 * echt EMAIL_FROM) wordt er niets verstuurd; de order staat dan alleen bij
 * "Te doen" op het dashboard.
 */

function resendConfig() {
  const apiKey = process.env.RESEND_API_KEY ?? "";
  const from = process.env.EMAIL_FROM ?? "";
  const address = /<([^>]+)>/.exec(from)?.[1] ?? from.trim();
  const usable = Boolean(apiKey && address.includes("@") && !/jouwdomein|example\./i.test(address));
  return usable ? { apiKey, address } : null;
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char,
  );

const euro = (value: number) =>
  new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(value);

const longDate = (value: string) =>
  value
    ? new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "long", year: "numeric" }).format(
        new Date(`${value.slice(0, 10)}T12:00:00`),
      )
    : "—";

export type NewOrderMail = {
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerNumber: string;
  placedBy: string;
  deliveryDate: string;
  pieces: number;
  subtotal: number;
  total: number;
  shippingCosts: number;
  notes: string;
  signedBy?: string;
  /** PNG data-URL van de handtekening. */
  signature?: string;
  /** Per artikel en kleur: maten met aantallen. */
  lines?: { code: string; name: string; color: string; sizes: string; pieces: number; amount: number }[];
};

/** Adres voor ordermeldingen: eigen instelling (bijv. sales@…), anders het bedrijfsadres. */
export async function orderNotificationAddress(organizationId: string) {
  const admin = getAdminClient();
  const [{ data: settings }, { data: portalSettings }] = await Promise.all([
    admin.from("company_settings").select("settings").eq("organization_id", organizationId).maybeSingle(),
    admin.from("portal_settings").select("order_notification_email").eq("organization_id", organizationId).maybeSingle(),
  ]);
  const company = (((settings?.settings ?? {}) as Record<string, unknown>).company ?? {}) as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const own = text(portalSettings?.order_notification_email);
  return { to: own.includes("@") ? own : text(company.email), bcc: text(company.emailBcc) };
}

export async function sendNewOrderNotification(options: NewOrderMail & {
  organizationId: string;
  origin: string;
}): Promise<{ sent: boolean; reason?: string }> {
  const config = resendConfig();
  if (!config) return { sent: false, reason: "not_configured" };

  const admin = getAdminClient();
  const { data } = await admin
    .from("company_settings")
    .select("settings")
    .eq("organization_id", options.organizationId)
    .maybeSingle();
  const company = (((data?.settings ?? {}) as Record<string, unknown>).company ?? {}) as Record<
    string,
    unknown
  >;
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const { data: portalSettings } = await admin
    .from("portal_settings")
    .select("order_notification_email")
    .eq("organization_id", options.organizationId)
    .maybeSingle();
  // Eigen adres voor ordermeldingen (bijv. sales@…), anders het bedrijfsadres.
  const to = text(portalSettings?.order_notification_email).includes("@")
    ? text(portalSettings?.order_notification_email)
    : text(company.email);
  if (!to.includes("@")) return { sent: false, reason: "no_recipient" };
  const bcc = text(company.emailBcc);
  const { subject, html, text: plain } = renderNewOrderMail(options, options.origin);

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: `STiTch <${config.address}>`,
      to: [to],
      bcc: bcc.includes("@") ? [bcc] : undefined,
      subject,
      html,
      text: plain,
      attachments: signatureAttachment(options.signature),
    }),
  });
  return response.ok ? { sent: true } : { sent: false, reason: `resend_${response.status}` };
}

export function renderNewOrderMail(options: NewOrderMail, origin: string) {
  const link = `${origin}/verkoop/${encodeURIComponent(options.orderId)}`;
  const facts: [string, string][] = [
    ["Klant", `${options.customerName}${options.customerNumber ? ` (${options.customerNumber})` : ""}`],
    ["Geplaatst door", options.placedBy || "—"],
    ["Gewenste leverdatum", longDate(options.deliveryDate)],
  ];
  if (options.notes) facts.push(["Opmerking klant", options.notes]);
  if (options.signedBy) facts.push(["Ondertekend door", options.signedBy]);
  const vat = options.total - options.subtotal - options.shippingCosts;
  const totals: [string, string][] = [
    ["Subtotaal", euro(options.subtotal)],
    ["Verzendkosten", options.shippingCosts > 0 ? euro(options.shippingCosts) : "Gratis"],
    ["Btw", euro(Math.max(0, vat))],
  ];
  const lines = options.lines ?? [];
  const subject = `Nieuwe order ${options.orderNumber} van ${options.customerName} via de klantomgeving`;

  // In de huisstijl van STiTch: donkerblauwe kop met logo, blauwe knop.
  const cell = "font-size:15px;line-height:1.5;";
  const rule = `<tr><td style="padding:0 32px;"><div style="border-top:1px solid #e3e8ee;"></div></td></tr>`;
  const html = `<!doctype html><html lang="nl"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1b2430;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f8;"><tr><td align="center" style="padding:32px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #dfe3e8;border-radius:10px;overflow:hidden;">
<tr><td style="background:#0c1a33;padding:18px 32px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="vertical-align:middle;"><img src="${escapeHtml(`${publicOrigin(origin)}/stitch-logo.png`)}" width="36" height="36" alt="" style="display:inline-block;vertical-align:middle;border:0;border-radius:8px;"><span style="display:inline-block;vertical-align:middle;margin-left:10px;font-size:19px;font-weight:700;color:#ffffff;">STiTch</span></td>
<td align="right" style="vertical-align:middle;font-size:13px;color:#8fa1b0;letter-spacing:0.5px;">ORDER ${escapeHtml(options.orderNumber)}</td>
</tr></table></td></tr>
<tr><td style="padding:28px 32px 0;">
<div style="display:inline-block;margin:0 0 14px;padding:3px 10px;border-radius:999px;background:#e9f4fb;color:#0875c1;font-size:12px;font-weight:700;">Klantomgeving</div>
<h1 style="margin:0 0 10px;font-size:22px;line-height:1.3;font-weight:700;color:#1b2430;">Nieuwe order van ${escapeHtml(options.customerName)}</h1>
<p style="margin:0 0 22px;font-size:15px;line-height:1.6;color:#5f6b7a;">Geplaatst via de klantomgeving en direct bevestigd. Wijs de voorraad toe in STiTch zodra die er is.</p>
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:6px;background:#0875c1;">
<a href="${escapeHtml(link)}" style="display:inline-block;padding:13px 22px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;">Bekijk de order in STiTch</a>
</td></tr></table>
</td></tr>
<tr><td style="height:28px;"></td></tr>
${rule}
<tr><td style="padding:22px 32px 0;">
<h2 style="margin:0 0 12px;font-size:16px;font-weight:700;color:#1b2430;">Ordergegevens</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${facts
  .map(
    ([label, value]) =>
      `<tr><td style="${cell}padding:4px 0;color:#87919e;width:42%;vertical-align:top;">${escapeHtml(label)}</td><td style="${cell}padding:4px 0;color:#1b2430;">${escapeHtml(value).replace(/\n/g, "<br>")}</td></tr>`,
  )
  .join("")}
</table>
${options.signature ? `<img src="${SIGNATURE_CID}" alt="Handtekening" width="220" style="display:block;margin-top:10px;width:220px;max-width:100%;height:auto;border:1px solid #e3e8ee;border-radius:6px;">` : ""}
</td></tr>
<tr><td style="height:22px;"></td></tr>
${
  lines.length
    ? `${rule}
<tr><td style="padding:22px 32px 0;">
<h2 style="margin:0 0 8px;font-size:16px;font-weight:700;color:#1b2430;">Overzicht</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${lines
  .map(
    (line) => `<tr><td style="${cell}padding:10px 0;border-bottom:1px solid #eef1f4;vertical-align:top;">
<span style="font-weight:700;color:#1b2430;">${escapeHtml(line.name)} × ${line.pieces}</span><br>
<span style="font-size:13px;color:#87919e;">${escapeHtml(line.code)} · ${escapeHtml(line.color)}<br>${escapeHtml(line.sizes)}</span>
</td><td align="right" style="${cell}padding:10px 0;border-bottom:1px solid #eef1f4;vertical-align:top;font-weight:700;white-space:nowrap;">${euro(line.amount)}</td></tr>`,
  )
  .join("")}
</table></td></tr>`
    : ""
}
<tr><td style="padding:14px 32px 28px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${totals
  .map(
    ([label, value]) =>
      `<tr><td style="${cell}padding:3px 0;color:#5f6b7a;">${escapeHtml(label)}</td><td align="right" style="${cell}padding:3px 0;color:#1b2430;">${escapeHtml(value)}</td></tr>`,
  )
  .join("")}
<tr><td style="padding:12px 0 0;font-size:15px;font-weight:700;color:#1b2430;border-top:1px solid #e3e8ee;">Totaal · ${options.pieces} stuks</td><td align="right" style="padding:12px 0 0;font-size:20px;font-weight:700;color:#1b2430;border-top:1px solid #e3e8ee;">${euro(options.total)}</td></tr>
</table></td></tr>
</table>
<p style="margin:16px 0 0;font-size:12px;color:#87919e;">Automatische melding van STiTch Fashion ERP.</p>
</td></tr></table></body></html>`;

  const text = [
    `Nieuwe order ${options.orderNumber} van ${options.customerName}`,
    "Geplaatst via de klantomgeving en direct bevestigd.",
    "",
    ...facts.map(([label, value]) => `${label}: ${value}`),
    "",
    ...lines.map((line) => `${line.name} (${line.code}, ${line.color}) × ${line.pieces}: ${line.sizes} · ${euro(line.amount)}`),
    "",
    ...totals.map(([label, value]) => `${label}: ${value}`),
    `Totaal: ${euro(options.total)}`,
    "",
    `Bekijk de order in STiTch: ${link}`,
  ].join("\n");
  return { subject, html, text };
}
