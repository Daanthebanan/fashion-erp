import { NextResponse } from "next/server";
import { AccessError, getAccess, requireInternal } from "@/lib/auth/access";

export const dynamic = "force-dynamic";

type Subscriber = {
  segment: "winkelier";
  email: string;
  fullName: string;
  language: string;
  customerNumber: string;
  companyName: string;
  city: string;
  subscribedAt: string;
};

const csvCell = (value: string) => {
  // Geen formules in Excel laten uitvoeren (=, +, -, @ aan het begin).
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/**
 * Winkeliers die zich in de klantomgeving hebben aangemeld voor mails over
 * nieuwe collecties en acties. Met ?format=csv als bestand, klaar om te
 * importeren in een mailprogramma (Klaviyo, Mailchimp, Shopify Email, …).
 * Consumenten staan in Shopify, niet hier.
 */
export async function GET(request: Request) {
  try {
    const access = await getAccess();
    requireInternal(access);

    const { data, error } = await access.supabase
      .from("customer_portal_users")
      .select("email, full_name, language, active, marketing_opt_in, marketing_opt_in_at, customers(customer_number, company_name, city)")
      .eq("organization_id", access.organizationId)
      .eq("marketing_opt_in", true)
      .eq("active", true)
      .order("marketing_opt_in_at", { ascending: false });
    if (error) {
      // Migratie 0009 nog niet gedraaid: nog niemand aangemeld.
      if (/marketing_opt_in/.test(error.message)) return NextResponse.json({ subscribers: [], needsMigration: true });
      throw new AccessError(error.message, 500);
    }

    const subscribers: Subscriber[] = (data ?? []).map((row) => {
      const customer = (Array.isArray(row.customers) ? row.customers[0] : row.customers) as
        | { customer_number?: string; company_name?: string; city?: string }
        | null;
      return {
        segment: "winkelier",
        email: String(row.email ?? ""),
        fullName: String(row.full_name ?? ""),
        language: row.language === "en" ? "en" : "nl",
        customerNumber: String(customer?.customer_number ?? ""),
        companyName: String(customer?.company_name ?? ""),
        city: String(customer?.city ?? ""),
        subscribedAt: row.marketing_opt_in_at ? String(row.marketing_opt_in_at) : "",
      };
    });

    if (new URL(request.url).searchParams.get("format") === "csv") {
      const header = ["email", "naam", "taal", "segment", "klantnummer", "bedrijf", "plaats", "aangemeld_op"];
      const rows = subscribers.map((s) =>
        [s.email, s.fullName, s.language, s.segment, s.customerNumber, s.companyName, s.city, s.subscribedAt.slice(0, 10)]
          .map(csvCell)
          .join(";"),
      );
      // BOM, zodat Excel de accenten goed toont.
      const csv = "\uFEFF" + [header.join(";"), ...rows].join("\r\n");
      return new NextResponse(csv, {
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="nieuwsbrief-winkeliers-${new Date().toISOString().slice(0, 10)}.csv"`,
          "cache-control": "no-store",
        },
      });
    }

    return NextResponse.json({ subscribers });
  } catch (error) {
    const status = error instanceof AccessError ? error.status : 500;
    return NextResponse.json({ error: error instanceof Error ? error.message : "Laden mislukt." }, { status });
  }
}
