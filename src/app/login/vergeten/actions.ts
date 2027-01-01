"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createLinkClient, getAdminClient } from "@/lib/supabase/admin";
import { sendAccountMail } from "@/lib/portal/account-mail";

/**
 * Wachtwoord vergeten, voor iedereen (medewerkers, agenten en klanten).
 * Supabase stuurt een mail met een link naar /login/wachtwoord, waar de
 * persoon een nieuw wachtwoord kiest. We zeggen altijd hetzelfde, zodat niet
 * te zien is welke e-mailadressen een account hebben.
 */
export async function requestPasswordReset(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const language = String(formData.get("lang") ?? "") === "en" ? "en" : "nl";
  const slug = String(formData.get("bedrijf") ?? "").toLowerCase();
  const validSlug = /^[a-z0-9][a-z0-9-]{1,39}$/.test(slug) ? slug : "";

  if (email.includes("@")) {
    const headerList = await headers();
    const host = headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "";
    const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
    const protocol = headerList.get("x-forwarded-proto") ?? (local ? "http" : "https");
    const origin = host ? `${protocol}://${host}` : (process.env.NEXT_PUBLIC_APP_URL ?? "");

    // Kwam de persoon via de inlogpagina van een bedrijf, dan de mail in de
    // naam van dat bedrijf; anders in de naam van STiTch.
    let organizationId: string | null = null;
    if (validSlug) {
      const { data } = await getAdminClient()
        .from("portal_settings")
        .select("organization_id")
        .eq("slug", validSlug)
        .eq("enabled", true)
        .maybeSingle()
        .then((result) => result, () => ({ data: null }));
      organizationId = data?.organization_id ? String(data.organization_id) : null;
    }

    const branded = await sendAccountMail({
      kind: "reset",
      email,
      organizationId,
      language,
      origin,
    }).catch(() => ({ sent: false }));

    if (!branded.sent) {
      await createLinkClient()
        .auth.resetPasswordForEmail(email, { redirectTo: `${origin}/login/wachtwoord` })
        .catch(() => undefined);
    }
  }

  const params = new URLSearchParams({ verstuurd: "1" });
  if (language === "en") params.set("lang", "en");
  if (validSlug) params.set("bedrijf", validSlug);
  redirect(`/login/vergeten?${params}`);
}
