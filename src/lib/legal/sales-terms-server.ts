import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { SalesTerms } from "@/lib/legal/sales-terms";

/**
 * De voorwaarden van een bedrijf: de geldende (laatste) versie, of een
 * bepaalde versie. null als het bedrijf nog geen voorwaarden heeft.
 */
export async function loadSalesTerms(
  supabase: SupabaseClient,
  organizationId: string,
  versionId = "",
): Promise<SalesTerms | null> {
  let query = supabase
    .from("sales_terms")
    .select("id, title, body, created_at")
    .eq("organization_id", organizationId);
  if (versionId) query = query.eq("id", versionId);
  const { data, error } = await query.order("version", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  return {
    id: String(data.id),
    title: String(data.title),
    body: String(data.body),
    createdAt: String(data.created_at),
  };
}

export type TermsAcceptance =
  | { ok: true; profile: Record<string, string> }
  | { ok: false; reason: "notAccepted" | "changed"; message: string };

/**
 * Legt vast met welke versie de klant akkoord gaat. Voorwaarden zijn de
 * verantwoordelijkheid van het merk zelf: heeft het merk er geen, dan hoeft de
 * klant ook nergens mee akkoord te gaan. Is er intussen een andere versie dan
 * de klant op het scherm had, dan moet die opnieuw akkoord gaan.
 */
export async function acceptSalesTerms(
  supabase: SupabaseClient,
  organizationId: string,
  input: Record<string, unknown> | null,
): Promise<TermsAcceptance> {
  const terms = await loadSalesTerms(supabase, organizationId);
  if (!terms) return { ok: true, profile: {} };
  // Een scherm dat nog van vóór deze controle open stond, stuurt geen versie mee.
  const shown = input?.termsVersionId;
  if (typeof shown === "string" && shown !== terms.id) {
    return {
      ok: false,
      reason: "changed",
      message: "De verkoopvoorwaarden zijn net gewijzigd. Open het ondertekenen opnieuw en laat de klant akkoord gaan met de nieuwe tekst.",
    };
  }
  if (input?.termsAccepted !== true) {
    return {
      ok: false,
      reason: "notAccepted",
      message: "Laat de klant akkoord gaan met de verkoopvoorwaarden.",
    };
  }
  return {
    ok: true,
    profile: {
      termsAcceptedAt: new Date().toISOString(),
      termsTitle: terms.title,
      termsVersionId: terms.id,
    },
  };
}
