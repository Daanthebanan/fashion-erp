import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { normalizeLanguage, translator } from "@/lib/portal/i18n";
import { portalLogin } from "../actions";
import { getShopifyHomepageImage } from "@/lib/shopify/homepage-image";
import styles from "../portal-app.module.css";

export const dynamic = "force-dynamic";

type Branding = { slug: string; name: string; logo: string } | null;

export default async function PortalLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ bedrijf?: string; lang?: string; fout?: string }>;
}) {
  const params = await searchParams;
  const language = normalizeLanguage(params.lang);
  const t = translator(language);
  const slug = String(params.bedrijf ?? "").toLowerCase();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) redirect("/portal");

  let branding: Branding = null;
  if (slug) {
    const { data } = await supabase.rpc("portal_branding", { p_slug: slug });
    branding = (data as Branding) ?? null;
  }

  // Achtergrond: de eerste foto van de webshop, als het bedrijf dat wil.
  let background: string | null = null;
  if (branding?.slug) {
    const { data: enabled } = await supabase.rpc("portal_background_enabled_by_slug", {
      p_slug: branding.slug,
    });
    if (enabled === true) background = await getShopifyHomepageImage();
  }

  const switchParams = new URLSearchParams();
  if (branding?.slug) switchParams.set("bedrijf", branding.slug);
  if (language === "nl") switchParams.set("lang", "en");
  // Contact voor wie zijn e-mailadres (de gebruikersnaam) kwijt is: de
  // zakelijke gegevens uit de bedrijfsinstellingen van dit bedrijf.
  let contact: { email: string; phone: string } | null = null;
  if (branding?.slug) {
    try {
      const admin = getAdminClient();
      const { data: portal } = await admin
        .from("portal_settings")
        .select("organization_id")
        .eq("slug", branding.slug)
        .eq("enabled", true)
        .maybeSingle();
      if (portal?.organization_id) {
        const { data: company } = await admin
          .from("company_settings")
          .select("settings")
          .eq("organization_id", portal.organization_id)
          .maybeSingle();
        const info = (((company?.settings ?? {}) as Record<string, unknown>).company ?? {}) as Record<
          string,
          unknown
        >;
        const email = typeof info.email === "string" ? info.email.trim() : "";
        const phone = typeof info.phone === "string" ? info.phone.trim() : "";
        if (email || phone) contact = { email, phone };
      }
    } catch {
      contact = null;
    }
  }

  const forgotParams = new URLSearchParams();
  if (language === "en") forgotParams.set("lang", "en");
  if (branding?.slug) forgotParams.set("bedrijf", branding.slug);

  return (
    <main
      className={`${styles.loginPage} ${background ? styles.withBackground : ""}`}
      style={background ? { backgroundImage: `url(${JSON.stringify(background)})` } : undefined}
    >
      <section className={styles.loginCard}>
        {branding?.logo ? (
          <img className={styles.loginLogo} src={`/api/portal/logo/${branding.slug}`} alt={branding.name} />
        ) : (
          <img className={styles.loginLogo} src="/stitch-logo.png" alt="STiTch" />
        )}
        <h1 className={styles.loginCompany}>{branding?.name ?? t("portalName")}</h1>
        <p className={styles.loginSub}>{t("loginIntro")}</p>

        {params.fout && <div className={styles.loginError}>{t("loginError")}</div>}

        <form action={portalLogin}>
          <input type="hidden" name="bedrijf" value={branding?.slug ?? ""} />
          <input type="hidden" name="lang" value={language} />
          <label>
            <span>{t("email")}</span>
            <input name="email" type="email" autoComplete="email" required />
          </label>
          <label>
            <span>{t("password")}</span>
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          <button className={styles.button} type="submit">
            {t("loginButton")}
          </button>
        </form>

        <div className={styles.loginLinks}>
          <Link href={`/login/vergeten${forgotParams.size ? `?${forgotParams}` : ""}`}>
            {t("forgotPassword")}
          </Link>
          <Link href={`/portal/inloggen?${switchParams}`}>
            {language === "nl" ? "English" : "Nederlands"}
          </Link>
        </div>
        <p className={styles.muted} style={{ marginTop: 16, textAlign: "center", lineHeight: 1.5 }}>
          {t("forgotEmail")}{" "}
          {contact ? (
            <>
              {t("forgotEmailContact", { company: branding?.name ?? "" })}{" "}
              {contact.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}
              {contact.email && contact.phone && " · "}
              {contact.phone && <a href={`tel:${contact.phone.replace(/[^+\d]/g, "")}`}>{contact.phone}</a>}
            </>
          ) : (
            t("forgotEmailGeneric")
          )}
        </p>
        <p className={styles.muted} style={{ marginTop: 24, textAlign: "center" }}>
          {t("poweredBy")}
        </p>
      </section>
    </main>
  );
}
