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
  | { ok: true; profile: { termsTitle: string; termsVersionId: string } }
  | { ok: false; reason: "missing" | "changed"; message: string };

/**
 * Legt vast met welke versie de klant akkoord gaat. Is er intussen een nieuwe
 * versie dan de klant op het scherm had, dan moet die opnieuw akkoord gaan.
 */
export async function acceptSalesTerms(
  supabase: SupabaseClient,
  organizationId: string,
  shownVersionId: unknown,
): Promise<TermsAcceptance> {
  const terms = await loadSalesTerms(supabase, organizationId);
  if (!terms) {
    return {
      ok: false,
      reason: "missing",
      message: "Er zijn nog geen verkoopvoorwaarden. Een eigenaar of administrator vult ze in bij Instellingen → Verkoopvoorwaarden.",
    };
  }
  const shown = String(shownVersionId ?? "").trim();
  if (shown && shown !== terms.id) {
    return {
      ok: false,
      reason: "changed",
      message: "De verkoopvoorwaarden zijn net gewijzigd. Open het ondertekenen opnieuw en laat de klant akkoord gaan met de nieuwe tekst.",
    };
  }
  return { ok: true, profile: { termsTitle: terms.title, termsVersionId: terms.id } };
}
