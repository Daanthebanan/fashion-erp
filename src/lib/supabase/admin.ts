import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let adminClient: SupabaseClient | null = null;

/**
 * Supabase met de service-rolsleutel: omzeilt RLS. Alleen gebruiken op de
 * server, en alleen na een eigen controle wie wat mag (bijvoorbeeld via een
 * databasefunctie die de klant bepaalt uit de ingelogde gebruiker).
 */
export function getAdminClient() {
  if (adminClient) return adminClient;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY ontbreekt op de server.");
  }

  adminClient = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return adminClient;
}

/** Een losse client voor e-maillinks (wachtwoord vergeten) zonder sessie. */
export function createLinkClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !key) {
    throw new Error("Supabase-omgevingsvariabelen ontbreken.");
  }

  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, flowType: "implicit" },
  });
}
