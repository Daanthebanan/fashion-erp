"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { normalizeLanguage } from "@/lib/portal/i18n";
import { PORTAL_LANG_COOKIE, PORTAL_ORG_COOKIE } from "@/lib/portal/server";

const cookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: 60 * 60 * 24 * 365,
};

function safeSlug(value: FormDataEntryValue | null) {
  const slug = String(value ?? "").toLowerCase();
  return /^[a-z0-9][a-z0-9-]{1,39}$/.test(slug) ? slug : "";
}

function loginUrl(slug: string, language: string, error?: boolean) {
  const params = new URLSearchParams();
  if (slug) params.set("bedrijf", slug);
  if (language === "en") params.set("lang", "en");
  if (error) params.set("fout", "1");
  const query = params.toString();
  return `/portal/inloggen${query ? `?${query}` : ""}`;
}

export async function portalLogin(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const slug = safeSlug(formData.get("bedrijf"));
  const language = normalizeLanguage(formData.get("lang"));

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) redirect(loginUrl(slug, language, true));

  const cookieStore = await cookies();
  cookieStore.set(PORTAL_LANG_COOKIE, language, cookieOptions);

  const { data } = await supabase.rpc("portal_memberships");
  const rows = (data ?? []) as { organization_id: string; slug: string | null }[];
  const chosen = rows.find((row) => slug && row.slug === slug) ?? rows[0];

  if (chosen) {
    cookieStore.set(PORTAL_ORG_COOKIE, chosen.organization_id, cookieOptions);
    await supabase.rpc("portal_touch_login", { p_organization_id: chosen.organization_id });
  }

  // Een medewerker of agent zonder klantaccount gaat naar het gewone STiTch.
  redirect(chosen ? "/portal" : "/");
}

export async function portalLogout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/portal/inloggen");
}

export async function portalSwitchCompany(formData: FormData) {
  const organizationId = String(formData.get("organizationId") ?? "");
  const supabase = await createClient();
  const { data } = await supabase.rpc("portal_memberships");
  const rows = (data ?? []) as { organization_id: string }[];

  if (rows.some((row) => row.organization_id === organizationId)) {
    const cookieStore = await cookies();
    cookieStore.set(PORTAL_ORG_COOKIE, organizationId, cookieOptions);
    await supabase.rpc("portal_touch_login", { p_organization_id: organizationId });
  }
  redirect("/portal");
}

export async function portalSetLanguage(formData: FormData) {
  const language = normalizeLanguage(formData.get("language"));
  const back = String(formData.get("back") ?? "/portal");
  const supabase = await createClient();
  await supabase.rpc("portal_set_language", { p_language: language });

  const cookieStore = await cookies();
  cookieStore.set(PORTAL_LANG_COOKIE, language, cookieOptions);
  redirect(back.startsWith("/portal") ? back : "/portal");
}
