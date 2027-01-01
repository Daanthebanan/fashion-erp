import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  getShopifyConfig,
  getShopInfo,
  missingShopifyConfig,
} from "@/lib/shopify/client";

/** Status van de Shopify-koppeling: instellingen, verbinding en laatste runs. */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Je sessie is verlopen." }, { status: 401 });

  const config = getShopifyConfig();
  let connection: {
    ok: boolean;
    shopName?: string;
    domain?: string;
    currency?: string;
    taxesIncluded?: boolean;
    location?: string;
    locations?: string[];
    error?: string;
  } = { ok: false };

  if (config) {
    try {
      const info = await getShopInfo(config);
      const location = config.locationId
        ? info.locations.nodes.find((item) => item.id === config.locationId)
        : info.location;
      connection = {
        ok: true,
        shopName: info.shop.name,
        domain: info.shop.myshopifyDomain,
        currency: info.shop.currencyCode,
        taxesIncluded: info.shop.taxesIncluded,
        location: location?.name,
        locations: info.locations.nodes.map((item) => item.name),
      };
    } catch (error) {
      connection = {
        ok: false,
        error: error instanceof Error ? error.message : "Verbinden mislukt.",
      };
    }
  }

  const { data: runs, error: runsError } = await supabase
    .from("shopify_sync_runs")
    .select("id, kind, dry_run, status, summary, started_at, finished_at, log")
    .order("started_at", { ascending: false })
    .limit(15);

  // Van elke run alleen de fouten meesturen, niet het hele logboek.
  type RunRow = { log?: Array<{ level?: string; message?: string; productCode?: string; sku?: string }> | null };
  const runsWithErrors = ((runs ?? []) as RunRow[]).map(({ log, ...run }) => ({
    ...run,
    errors: (log ?? [])
      .filter((entry) => entry.level === "error")
      .slice(0, 10)
      .map((entry) => `${entry.productCode ?? entry.sku ? `${entry.productCode ?? entry.sku}: ` : ""}${entry.message ?? ""}`),
  }));

  return NextResponse.json({
    configured: Boolean(config),
    missing: missingShopifyConfig(),
    apiVersion: config?.apiVersion ?? null,
    connection,
    runs: runsWithErrors,
    runsError: runsError ? "Logboektabel ontbreekt nog (migratie niet uitgevoerd)." : null,
  });
}
