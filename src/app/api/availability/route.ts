import { NextResponse } from "next/server";
import { AccessError, getAccess, requireAgency } from "@/lib/auth/access";
import { agentCatalogToProducts } from "@/lib/agent-catalog";

export const dynamic = "force-dynamic";

/**
 * Beschikbaarheid per artikel, kleur en maat: voorraad, gereserveerd,
 * vrij op voorraad en open-to-buy. Zonder prijzen, dus geschikt voor
 * agenten en de binnendienst.
 */
export async function GET() {
  try {
    const access = await getAccess();
    requireAgency(access);

    const { data, error } = await access.supabase.rpc("agent_catalog", {
      p_organization_id: access.organizationId,
    });

    if (error) throw new AccessError(error.message, 500);

    const products = agentCatalogToProducts(data).map((product) => ({
      id: product.id,
      code: product.code,
      name: product.name,
      collection: product.collection,
      category: product.category,
      status: product.status,
      sizes: product.sizes,
      variants: product.variants.map((variant) => ({
        color: variant.color,
        colorCode: variant.colorCode ?? "",
        size: variant.size,
        physicalStock: variant.physicalStock,
        reservedStock: variant.reservedStock,
        availableStock: variant.availableStock,
        openToBuy: variant.openToBuy,
      })),
    }));

    return NextResponse.json(products);
  } catch (error) {
    const status = error instanceof AccessError ? error.status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Beschikbaarheid ophalen mislukt." },
      { status },
    );
  }
}
