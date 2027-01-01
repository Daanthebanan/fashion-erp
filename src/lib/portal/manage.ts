import "server-only";

import { headers } from "next/headers";
import { AccessError, type Access } from "@/lib/auth/access";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Klant-id uit de app (legacy_id of uuid) naar de uuid in de database. */
export async function resolveCustomerUuid(access: Access, id: string) {
  let query = access.supabase
    .from("customers")
    .select("id")
    .eq("organization_id", access.organizationId);
  query = UUID_PATTERN.test(id) ? query.eq("id", id) : query.eq("legacy_id", id);
  const { data, error } = await query.maybeSingle();
  if (error) throw new AccessError(error.message, 500);
  if (!data) throw new AccessError("Klant niet gevonden.", 404);
  return String(data.id);
}

/**
 * Het adres waarop deze STiTch draait, voor links in mails. Eerst het adres
 * van het verzoek zelf (zodat een link ook lokaal of op een testversie naar
 * dezelfde plek terugwijst), anders NEXT_PUBLIC_APP_URL.
 */
export async function appOrigin() {
  const headerList = await headers();
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "";
  if (host) {
    const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
    const protocol = headerList.get("x-forwarded-proto") ?? (local ? "http" : "https");
    return `${protocol}://${host}`;
  }
  return process.env.NEXT_PUBLIC_APP_URL ?? "";
}

export type PortalUserRow = {
  id: string;
  email: string;
  fullName: string;
  language: "nl" | "en";
  active: boolean;
  invitedAt: string;
  lastLoginAt: string | null;
  /** Aangemeld voor mails over nieuwe collecties en acties (sinds migratie 0009). */
  marketingOptIn: boolean;
  marketingOptInAt: string | null;
};

export function toPortalUser(row: Record<string, unknown>): PortalUserRow {
  return {
    id: String(row.id),
    email: String(row.email ?? ""),
    fullName: String(row.full_name ?? ""),
    language: row.language === "en" ? "en" : "nl",
    active: row.active !== false,
    invitedAt: String(row.invited_at ?? ""),
    lastLoginAt: row.last_login_at ? String(row.last_login_at) : null,
    marketingOptIn: row.marketing_opt_in === true,
    marketingOptInAt: row.marketing_opt_in_at ? String(row.marketing_opt_in_at) : null,
  };
}
