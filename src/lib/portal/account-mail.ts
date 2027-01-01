import "server-only";

import { getAdminClient } from "@/lib/supabase/admin";
import type { PortalLanguage } from "@/lib/portal/i18n";

/**
 * Mails over een account (uitnodiging, wachtwoord vergeten) in de naam en
 * stijl van het bedrijf, verstuurd door STiTch zelf via Resend.
 *
 * Supabase maakt alleen de link (generateLink) en verstuurt zelf niets. Is
 * Resend nog niet ingesteld (RESEND_API_KEY en EMAIL_FROM met een echt
 * adres), dan geeft sendAccountMail { sent: false } terug en gebruikt de
 * aanroeper de standaardmail van Supabase.
 */

export type Branding = {
  name: string;
  slug: string;
  hasLogo: boolean;
  replyTo: string;
  /** Instellingen → Bedrijfsinstellingen: "Afzendernaam e-mail" en "Afzender e-mailadres". */
  fromName: string;
  fromAddress: string;
};

export type AccountMailKind = "invite" | "reset" | "access";

export function resendConfig() {
  const apiKey = process.env.RESEND_API_KEY ?? "";
  const from = process.env.EMAIL_FROM ?? "";
  const address = /<([^>]+)>/.exec(from)?.[1] ?? from.trim();
  const usable = Boolean(apiKey && address.includes("@") && !/jouwdomein|example\./i.test(address));
  return usable ? { apiKey, address } : null;
}

/**
 * Afzender van klantmails. Heeft het bedrijf een eigen afzenderadres ingesteld
 * (bijv. info@opheathelabel.nl; dat domein moet in Resend geverifieerd zijn),
 * dan dat adres. Anders een adres op het STiTch-domein op basis van het adres
 * in de klantomgeving: ophea → ophea@stitchfashionerp.com.
 */
export function senderAddress(defaultAddress: string, slug: string) {
  const domain = defaultAddress.split("@")[1] ?? "";
  const local = slug.toLowerCase().replace(/[^a-z0-9.-]/g, "");
  return domain && local ? `${local}@${domain}` : defaultAddress;
}

/**
 * Plaatjes in een mail laadt de mailprovider (Gmail haalt ze via zijn eigen
 * servers op), dus nooit van localhost: dan het live adres.
 */
export function publicOrigin(origin: string) {
  return /\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ? "https://www.stitchfashionerp.com" : origin;
}

/** Handtekening (PNG data-URL) als bijlage die in de mail zelf wordt getoond (cid:handtekening). */
export function signatureAttachment(signature: string | undefined) {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(signature ?? "");
  return match ? [{ filename: "handtekening.png", content: match[1], content_id: "handtekening" }] : undefined;
}

export const SIGNATURE_CID = "cid:handtekening";

export function accountMailConfigured() {
  return resendConfig() !== null;
}

export async function loadBranding(organizationId: string | null): Promise<Branding> {
  const fallback: Branding = { name: "STiTch", slug: "", hasLogo: false, replyTo: "", fromName: "", fromAddress: "" };
  if (!organizationId) return fallback;

  const admin = getAdminClient();
  const [{ data: settings }, { data: portal }] = await Promise.all([
    admin.from("company_settings").select("settings").eq("organization_id", organizationId).maybeSingle(),
    admin
      .from("portal_settings")
      .select("display_name, slug, enabled")
      .eq("organization_id", organizationId)
      .maybeSingle(),
  ]);

  const company = (((settings?.settings ?? {}) as Record<string, unknown>).company ?? {}) as Record<
    string,
    unknown
  >;
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

  return {
    name:
      text(portal?.display_name) || text(company.tradeName) || text(company.name) || fallback.name,
    slug: portal?.enabled ? text(portal?.slug) : "",
    hasLogo: text(company.portalLogoDataUrl || company.logoDataUrl).startsWith("data:image/"),
    replyTo: text(company.emailReplyTo) || text(company.email),
    fromName: text(company.emailFromName),
    fromAddress: text(company.emailFromAddress).includes("@") ? text(company.emailFromAddress) : "",
  };
}

export const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char,
  );

const texts = {
  nl: {
    inviteSubject: (company: string) => `Je toegang tot de klantomgeving van ${company}`,
    inviteIntro: (company: string) =>
      `${company} heeft je uitgenodigd voor de klantomgeving. Daar zie je de collectie met je eigen prijzen, wat er beschikbaar is en je orders en facturen.`,
    inviteButton: "Kies je wachtwoord",
    inviteHeading: "Welkom in de klantomgeving",
    resetHeading: "Kies een nieuw wachtwoord",
    accessHeading: "Je hebt nu toegang",
    inviteAfter: (login: string) => `Daarna log je in op ${login}.`,
    resetSubject: (company: string) => `Nieuw wachtwoord voor ${company}`,
    resetIntro: "Je hebt gevraagd om een nieuw wachtwoord. Klik op de knop en kies een nieuw wachtwoord.",
    resetButton: "Kies een nieuw wachtwoord",
    resetIgnore: "Heb je dit niet gevraagd? Dan hoef je niets te doen; je wachtwoord blijft hetzelfde.",
    accessSubject: (company: string) => `Je hebt nu toegang tot de klantomgeving van ${company}`,
    accessIntro: (company: string) =>
      `${company} heeft je toegang gegeven tot de klantomgeving. Je logt in met je bestaande e-mailadres en wachtwoord.`,
    accessButton: "Naar de klantomgeving",
    validity: "De link werkt één keer. Is hij verlopen, vraag dan via \"Wachtwoord vergeten\" een nieuwe aan.",
    greeting: (name: string) => (name ? `Beste ${name},` : "Beste,"),
    footer: (company: string) => `Deze mail is verstuurd namens ${company} via STiTch Fashion ERP.`,
  },
  en: {
    inviteSubject: (company: string) => `Your access to the ${company} customer portal`,
    inviteIntro: (company: string) =>
      `${company} has invited you to its customer portal. There you can see the collection with your own prices, current availability and your orders and invoices.`,
    inviteButton: "Choose your password",
    inviteHeading: "Welcome to the customer portal",
    resetHeading: "Choose a new password",
    accessHeading: "You now have access",
    inviteAfter: (login: string) => `After that, sign in at ${login}.`,
    resetSubject: (company: string) => `New password for ${company}`,
    resetIntro: "You asked for a new password. Click the button and choose a new password.",
    resetButton: "Choose a new password",
    resetIgnore: "Didn't ask for this? Then you don't need to do anything; your password stays the same.",
    accessSubject: (company: string) => `You now have access to the ${company} customer portal`,
    accessIntro: (company: string) =>
      `${company} has given you access to its customer portal. Sign in with your existing email address and password.`,
    accessButton: "Go to the customer portal",
    validity: "The link works once. If it has expired, request a new one via \"Forgot your password\".",
    greeting: (name: string) => (name ? `Dear ${name},` : "Hello,"),
    footer: (company: string) => `This email was sent on behalf of ${company} via STiTch Fashion ERP.`,
  },
};

export function renderMail(options: {
  language: PortalLanguage;
  branding: Branding;
  origin: string;
  kind: AccountMailKind;
  link: string;
  fullName: string;
}) {
  const { language, branding, origin, kind, link, fullName } = options;
  const t = texts[language];
  const company = branding.name;
  const loginUrl = branding.slug ? `${origin}/portal/${branding.slug}` : `${origin}/login`;

  const subject =
    kind === "invite" ? t.inviteSubject(company) : kind === "reset" ? t.resetSubject(company) : t.accessSubject(company);
  const intro =
    kind === "invite" ? t.inviteIntro(company) : kind === "reset" ? t.resetIntro : t.accessIntro(company);
  const button =
    kind === "invite" ? t.inviteButton : kind === "reset" ? t.resetButton : t.accessButton;
  const after =
    kind === "invite" ? t.inviteAfter(loginUrl) : kind === "reset" ? t.resetIgnore : "";
  const validity = kind === "access" ? "" : t.validity;
  const heading =
    kind === "invite" ? t.inviteHeading : kind === "reset" ? t.resetHeading : t.accessHeading;

  const logo =
    branding.hasLogo && branding.slug
      ? `<img src="${escapeHtml(`${publicOrigin(origin)}/api/portal/logo/${branding.slug}`)}" alt="${escapeHtml(company)}" height="56" style="height:56px;max-width:220px;display:inline-block;border:0;">`
      : `<span style="font-size:22px;letter-spacing:2px;color:#ffffff;">${escapeHtml(company.toUpperCase())}</span>`;


  // Opzet zoals de bevestigingsmails van Shopify: wit, rustig, logo links,
  // grote kop, één duidelijke knop en een dunne lijn boven de voettekst.
  const html = `<!doctype html><html lang="${language}"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;600&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#333333;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f0ece4;"><tr><td style="height:44px;line-height:44px;font-size:1px;">&nbsp;</td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#000000;"><tr><td align="center" style="padding:20px 16px;">${logo}</td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;"><tr><td align="center" style="padding:40px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
<tr><td style="padding:0;">
<h1 style="margin:0 0 16px;font-family:'Playfair Display',Georgia,'Times New Roman',serif;font-size:28px;line-height:1.3;font-weight:400;color:#111111;">${escapeHtml(heading)}</h1>
<p style="margin:0 0 12px;font-size:16px;line-height:1.6;color:#777777;">${escapeHtml(t.greeting(fullName))}</p>
<p style="margin:0 0 28px;font-size:16px;line-height:1.6;color:#777777;">${escapeHtml(intro)}</p>
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:4px;background:#111111;">
<a href="${escapeHtml(link)}" style="display:inline-block;padding:16px 28px;font-size:16px;color:#ffffff;text-decoration:none;">${escapeHtml(button)}</a>
</td></tr></table>
${after ? `<p style="margin:24px 0 0;font-size:14px;line-height:1.6;color:#777777;">${escapeHtml(after)}</p>` : ""}
${validity ? `<p style="margin:8px 0 0;font-size:14px;line-height:1.6;color:#999999;">${escapeHtml(validity)}</p>` : ""}
</td></tr>
<tr><td style="padding:40px 0 0;"><div style="border-top:1px solid #e5e5e5;"></div></td></tr>
<tr><td style="padding:20px 0 0;font-size:13px;line-height:1.6;color:#999999;">${escapeHtml(t.footer(company))}</td></tr>
</table></td></tr></table></body></html>`;

  const text = [t.greeting(fullName), "", intro, "", `${button}: ${link}`, after, validity, "", t.footer(company)]
    .filter((line) => line !== undefined)
    .join("\n");

  return { subject, html, text };
}

/**
 * Maak de link en verstuur de mail. Geeft { sent: false, reason } terug als
 * Resend niet is ingesteld; dan is er nog niets verstuurd en geen link
 * gemaakt.
 */
export async function sendAccountMail(options: {
  kind: AccountMailKind;
  email: string;
  organizationId: string | null;
  language: PortalLanguage;
  fullName?: string;
  origin: string;
}): Promise<{ sent: boolean; reason?: "not-configured" | "exists"; error?: string }> {
  const config = resendConfig();
  if (!config) return { sent: false, reason: "not-configured" };

  const admin = getAdminClient();
  const branding = await loadBranding(options.organizationId);
  const redirectTo = `${options.origin}/login/wachtwoord`;
  let kind = options.kind;
  let link = "";

  if (kind === "invite") {
    const { data, error } = await admin.auth.admin.generateLink({
      type: "invite",
      email: options.email,
      options: { redirectTo, data: { full_name: options.fullName ?? "" } },
    });
    if (error && /already|registered|exists/i.test(error.message)) {
      // Het account bestaat al: alleen melden dat er toegang is.
      kind = "access";
    } else if (error || !data?.properties?.action_link) {
      return { sent: false, error: error?.message ?? "Link maken is mislukt." };
    } else {
      link = data.properties.action_link;
    }
  } else if (kind === "reset") {
    const { data, error } = await admin.auth.admin.generateLink({
      type: "recovery",
      email: options.email,
      options: { redirectTo },
    });
    // Onbekend adres: niets versturen, maar ook niets verraden.
    if (error || !data?.properties?.action_link) return { sent: true };
    link = data.properties.action_link;
  }

  if (kind === "access") {
    link = branding.slug ? `${options.origin}/portal/${branding.slug}` : `${options.origin}/portal/inloggen`;
  }

  const mail = renderMail({
    language: options.language,
    branding,
    origin: options.origin,
    kind,
    link,
    fullName: options.fullName ?? "",
  });

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: `${(branding.fromName || branding.name).replace(/[<>"]/g, "")} <${
        branding.fromAddress || senderAddress(config.address, branding.slug)
      }>`,
      reply_to: branding.replyTo || undefined,
      to: [options.email],
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
    }),
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    return { sent: false, error: body?.message ?? `Versturen is mislukt (${response.status}).` };
  }

  return { sent: true, reason: kind === "access" ? "exists" : undefined };
}
