import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

function reply(status: number, error: string) {
  return NextResponse.json({ error }, { status });
}

/**
 * Wachtwoord wijzigen voor de ingelogde gebruiker zelf (elke rol).
 * De gebruiker is al ingelogd; het wachtwoord geldt altijd voor het account
 * van deze sessie, nooit voor iemand anders. Daarna worden de andere
 * apparaten van deze gebruiker afgemeld. Wachtwoorden worden nergens gelogd
 * of teruggestuurd.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user?.email) return reply(401, "Je sessie is verlopen. Log opnieuw in.");

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const newPassword = typeof body?.newPassword === "string" ? body.newPassword : "";

  if (newPassword.length < 8) return reply(400, "Kies een nieuw wachtwoord van minimaal 8 tekens.");
  if (newPassword.length > 72) return reply(400, "Kies een nieuw wachtwoord van maximaal 72 tekens.");

  let admin;
  try {
    admin = getAdminClient();
  } catch {
    return reply(500, "Wachtwoord wijzigen is op de server nog niet ingesteld.");
  }

  const { error: updateError } = await admin.auth.admin.updateUserById(user.id, {
    password: newPassword,
  });
  if (updateError) {
    return reply(400, "Het nieuwe wachtwoord kon niet worden opgeslagen. Kies een ander wachtwoord.");
  }

  // Andere apparaten afmelden; dit apparaat blijft ingelogd.
  const { error: signOutError } = await supabase.auth.signOut({ scope: "others" });

  return NextResponse.json({ ok: true, otherDevicesSignedOut: !signOutError });
}
