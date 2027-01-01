import { NextResponse } from "next/server";
import { AccessError, getAccess, requireInternal } from "@/lib/auth/access";
import { resolveSalesPriceWith, type SalesPriceInput } from "@/lib/pricing/resolve";
import { loadPricingData } from "@/lib/pricing/server";

export const dynamic = "force-dynamic";

/**
 * Prijzen op de server berekenen, met dezelfde regels als het ordervenster.
 * Body: { lines: SalesPriceInput[] } (maximaal 500 regels).
 * De klantomgeving gebruikt straks dezelfde berekening bij het plaatsen van
 * een order, zodat een klant de prijs niet in de browser kan aanpassen.
 */
export async function POST(request: Request) {
  try {
    const access = await getAccess();
    requireInternal(access);

    const body = (await request.json().catch(() => null)) as { lines?: unknown } | null;
    const lines = Array.isArray(body?.lines) ? (body.lines as Record<string, unknown>[]) : null;
    if (!lines || lines.length > 500) {
      throw new AccessError("Stuur tussen 0 en 500 orderregels mee.", 400);
    }

    const data = await loadPricingData(access.supabase, access.organizationId);
    const prices = lines.map((line) => {
      const input: SalesPriceInput = {
        basePrice: Number(line.basePrice) || 0,
        customerId: String(line.customerId ?? ""),
        priceListId: String(line.priceListId ?? ""),
        productId: String(line.productId ?? ""),
        variantId: String(line.variantId ?? ""),
        quantity: Number(line.quantity) || 1,
        orderDate: line.orderDate ? String(line.orderDate) : undefined,
      };
      return resolveSalesPriceWith(data, input);
    });

    return NextResponse.json({ prices });
  } catch (error) {
    const status = error instanceof AccessError ? error.status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Prijzen berekenen is mislukt." },
      { status },
    );
  }
}
