"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function login(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    redirect(
      `/login?error=${encodeURIComponent(
        "E-mailadres of wachtwoord is onjuist.",
      )}`,
    );
  }

  redirect("/");
}

/**
 * Meldt alleen dit apparaat af; andere apparaten blijven ingelogd. De
 * aanroeper laadt daarna de inlogpagina helemaal opnieuw, zodat er geen
 * bedrijfsdata in het geheugen van de browser achterblijft.
 */
export async function logout(): Promise<{ ok: boolean }> {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });

  // Ook bij een storing van de inlogserver wordt de sessie hier gewist; wat
  // telt is of dit apparaat nog is ingelogd.
  const { data } = await supabase.auth.getSession();
  return { ok: !data.session };
}
