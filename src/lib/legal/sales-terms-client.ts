import type { SalesTerms } from "@/lib/legal/sales-terms";

/** Voorwaarden van het eigen bedrijf; zonder versie de geldende tekst. */
export async function fetchSalesTerms(versionId = ""): Promise<SalesTerms | null> {
  const response = await fetch(
    `/api/sales-terms${versionId ? `?id=${encodeURIComponent(versionId)}` : ""}`,
    { cache: "no-store" },
  );
  const body = (await response.json().catch(() => null)) as
    | { terms?: SalesTerms | null; error?: string }
    | null;
  if (!response.ok || !body) {
    throw new Error(body?.error ?? "De verkoopvoorwaarden konden niet worden geladen.");
  }
  return body.terms ?? null;
}
