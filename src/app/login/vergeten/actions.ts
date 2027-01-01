"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createLinkClient } from "@/lib/supabase/admin";

/**
 * Wachtwoord vergeten, voor iedereen (medewerkers, agenten en klanten).
 * Supabase stuurt een mail met een link naar /login/wachtwoord, waar de
 * persoon een nieuw wachtwoord kiest. We zeggen altijd hetzelfde, zodat niet
 * te zien is welke e-mailadressen een account hebben.
 */
export async function requestPasswordReset(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const language = String(formData.get("lang") ?? "") === "en" ? "en" : "nl";

  if (email.includes("@")) {
    const headerList = await headers();
    const host = headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "";
    const protocol = headerList.get("x-forwarded-proto") ?? "https";
    const origin = process.env.NEXT_PUBLIC_APP_URL || (host ? `${protocol}://${host}` : "");

    await createLinkClient()
      .auth.resetPasswordForEmail(email, { redirectTo: `${origin}/login/wachtwoord` })
      .catch(() => undefined);
  }

  redirect(`/login/vergeten?verstuurd=1${language === "en" ? "&lang=en" : ""}`);
}
