import "server-only";

import { resolveRights, type Rights } from "@/lib/auth/rights";
import { createClient } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

export class AccessError extends Error {
  constructor(
    message: string,
    public status = 403,
  ) {
    super(message);
  }
}

export type Access = {
  supabase: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  email: string;
  organizationId: string;
  role: string;
  fullName: string;
  agencyId: string | null;
  isAgent: boolean;
  isAdmin: boolean;
  rights: Rights;
};

/**
 * Wie doet dit verzoek: gebruiker, actieve organisatie, rol en (voor een
 * agent) het agentschap. Alle API-routes die agenten mogen gebruiken
 * bepalen hiermee wat ze teruggeven; de database dwingt hetzelfde af met
 * restrictieve policies.
 */
export async function getAccess(): Promise<Access> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    throw new AccessError("Je sessie is verlopen. Log opnieuw in.", 401);
  }

  // select("*") zodat dit ook werkt zolang de agentkolommen nog niet bestaan.
  const { data: memberships, error } = await supabase
    .from("organization_members")
    .select("*")
    .eq("user_id", user.id)
    .eq("active", true);

  if (error) throw new AccessError(error.message, 500);

  const rows = (memberships ?? []) as Row[];

  if (!rows.length) {
    throw new AccessError(
      "Er is geen actieve organisatie aan dit account gekoppeld.",
      403,
    );
  }

  const { data: preference } = await supabase
    .from("user_preferences")
    .select("active_organization_id")
    .eq("user_id", user.id)
    .maybeSingle();

  const preferred = String(preference?.active_organization_id ?? "");
  const membership =
    rows.find((row) => String(row.organization_id) === preferred) ?? rows[0];
  const role = String(membership.role ?? "read_only");
  const isAgent = role === "agent";
  const agencyId = membership.agency_id ? String(membership.agency_id) : null;

  return {
    supabase,
    userId: user.id,
    email: user.email ?? "",
    organizationId: String(membership.organization_id),
    role,
    fullName: String(membership.full_name ?? ""),
    agencyId,
    isAgent,
    isAdmin: role === "owner" || role === "admin",
    rights: resolveRights(role, membership.permissions),
  };
}

/** Voor routes die een agent nooit mag gebruiken. */
export function requireInternal(access: Access) {
  if (access.isAgent) {
    throw new AccessError("Deze actie is niet beschikbaar voor agenten.", 403);
  }
}

/** Voor routes die alleen een eigenaar of admin mag gebruiken. */
export function requireAdmin(access: Access) {
  if (!access.isAdmin) {
    throw new AccessError(
      "Alleen een eigenaar of administrator kan dit doen.",
      403,
    );
  }
}

/** Een agent zonder agentschap mag niets zien. */
export function requireAgency(access: Access) {
  if (access.isAgent && !access.agencyId) {
    throw new AccessError(
      "Dit account is nog niet aan een agentschap gekoppeld.",
      403,
    );
  }
}
