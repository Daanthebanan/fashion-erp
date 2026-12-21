import "server-only";

type Row = Record<string, unknown>;

const num = (value: unknown) =>
  Number.isFinite(Number(value)) ? Number(value) : 0;
const text = (value: unknown) => (value == null ? "" : String(value));

/**
 * Zet de uitvoer van de databasefunctie agent_catalog om naar de
 * artikelvorm die de schermen kennen. Inkoop-, kost- en margevelden staan
 * altijd op 0 en de leverancier is leeg: een agent krijgt die nooit te zien.
 */
export function agentCatalogToProducts(items: unknown) {
  const rows = Array.isArray(items) ? (items as Row[]) : [];

  return rows.map((row) => {
    const variants = (Array.isArray(row.variants) ? (row.variants as Row[]) : []).map(
      (variant) => ({
        id: text(variant.legacyId) || text(variant.id),
        sku: text(variant.sku),
        color: text(variant.color),
        colorCode: text(variant.colorCode) || undefined,
        size: text(variant.size),
        ean: text(variant.ean) || undefined,
        physicalStock: num(variant.physicalStock),
        reservedStock: num(variant.reservedStock),
        availableStock: num(variant.availableStock),
        purchasedQuantity: num(variant.purchasedQuantity),
        soldQuantity: num(variant.soldQuantity),
        openToBuy: num(variant.openToBuy),
        purchasePrice: 0,
        wholesalePrice: num(row.wholesalePrice),
        shippingCosts: 0,
        otherCosts: 0,
        totalCost: 0,
        brandMarkup: 0,
        recommendedRetailPrice: num(row.recommendedRetailPrice),
        retailerMarkup: 0,
        pricingStrategy: "manual",
        pricingLocks: {},
      }),
    );

    return {
      id: text(row.legacyId) || text(row.id),
      databaseId: text(row.id),
      code: text(row.code),
      name: text(row.name),
      collection: text(row.collection),
      category: text(row.category),
      supplier: "",
      supplierId: "",
      supplierProductCode: "",
      status: text(row.status) || "Actief",
      vatCode: text(row.vatCode) || "2V",
      brand: text(row.brand),
      material: text(row.material),
      garmentType: text(row.garmentType),
      fit: text(row.fit),
      colorFamily: text(row.colorFamily),
      seasonType: text(row.seasonType) || "Doorlopend",
      countryOfOrigin: "",
      description: text(row.description),
      purchasePrice: 0,
      wholesalePrice: num(row.wholesalePrice),
      shippingCosts: 0,
      otherCosts: 0,
      totalCost: 0,
      brandMarkup: 0,
      recommendedRetailPrice: num(row.recommendedRetailPrice),
      retailerMarkup: 0,
      pricingStrategy: "manual",
      pricingLocks: {},
      colors: Array.isArray(row.colors) ? row.colors.map(text) : [],
      sizes: Array.isArray(row.sizes) ? row.sizes.map(text) : [],
      variants,
      createdAt: text(row.createdAt),
      updatedAt: text(row.updatedAt),
    };
  });
}
