import {
  getBrands,
  getCategories,
  getColors,
  getProductTypes,
  getSizes,
  getSuppliers,
  getCollections,
} from "@/lib/master-data";

function normalize(value: string) {
  return value.trim().toLowerCase();
}

function exists(
  value: string | undefined,
  items: { name: string; code?: string }[],
) {
  if (!value) return true;

  // Collecties staan op artikelen als code (bijv. HS27); accepteer
  // daarom zowel de naam als de code.
  return items.some(
    (item) =>
      normalize(item.name) === normalize(value) ||
      (item.code !== undefined &&
        normalize(item.code) === normalize(value)),
  );
}

function addMissing(
  target: string[],
  value: string | undefined,
  items: { name: string; code?: string }[],
) {
  if (
    value &&
    !exists(value, items)
  ) {
    target.push(value);
  }
}

export function validateImportMasterData(input: {
  brand?: string;
  color?: string;
  size?: string;
  category?: string;
  productType?: string;
  supplier?: string;
  collection?: string;
}) {
  const missing = {
    brands: [] as string[],
    colors: [] as string[],
    sizes: [] as string[],
    categories: [] as string[],
    productTypes: [] as string[],
    suppliers: [] as string[],
    collections: [] as string[],
  };

  addMissing(
    missing.brands,
    input.brand,
    getBrands(),
  );

  addMissing(
    missing.colors,
    input.color,
    getColors(),
  );

  addMissing(
    missing.sizes,
    input.size,
    getSizes(),
  );

  addMissing(
    missing.categories,
    input.category,
    getCategories(),
  );

  addMissing(
    missing.productTypes,
    input.productType,
    getProductTypes(),
  );

  const suppliers = getSuppliers();

  if (
    input.supplier &&
    !suppliers.some(
      (supplier) =>
        normalize(supplier.companyName) ===
        normalize(input.supplier!),
    )
  ) {
    missing.suppliers.push(input.supplier);
  }

  addMissing(
    missing.collections,
    input.collection,
    getCollections(),
  );

  const hasErrors =
    Object.values(missing)
      .some(
        (items) => items.length > 0,
      );

  return {
    valid: !hasErrors,
    missing,
    errors: Object.entries(missing)
      .flatMap(
        ([type, items]) =>
          items.map(
            (item) =>
              `${type}: ${item}`,
          ),
      ),
  };
}


export function formatMasterDataErrors(
  missing: {
    brands: string[];
    colors: string[];
    sizes: string[];
    categories: string[];
    productTypes: string[];
    suppliers: string[];
    collections: string[];
  },
) {
  const labels: Record<string, string> = {
    brands: "Merken",
    colors: "Kleuren",
    sizes: "Maten",
    categories: "Categorieën",
    productTypes: "Producttypes",
    suppliers: "Leveranciers",
    collections: "Collecties",
  };

  const lines: string[] = [
    "Import kan niet worden uitgevoerd.",
    "",
    "De volgende gegevens ontbreken in Stamgegevens:",
    "",
  ];

  Object.entries(missing).forEach(([key, values]) => {
    if (values.length > 0) {
      lines.push(`${labels[key]}:`);
      values.forEach((value) => {
        lines.push(`- ${value}`);
      });
      lines.push("");
    }
  });

  lines.push(
    "Maak deze gegevens eerst aan via Instellingen → Stamgegevens en upload daarna opnieuw.",
  );

  return lines;
}

/**
 * Dezelfde controle, maar dan voor het artikelscherm: per ontbrekend gegeven
 * één zin die zegt wat er mis is en wat je moet doen. Er is daar geen import,
 * dus die tekst van formatMasterDataErrors past er niet.
 */
export function formatArticleMasterDataErrors(
  missing: ReturnType<typeof validateImportMasterData>["missing"],
) {
  const messages: Record<keyof typeof missing, (value: string) => string> = {
    brands: (value) =>
      `Het merk "${value}" staat niet in Stamgegevens, of is daar uitgezet. Kies een merk uit de lijst.`,
    collections: (value) =>
      `De collectie "${value}" staat niet in Stamgegevens, of is daar uitgezet. Kies een collectie uit de lijst.`,
    productTypes: (value) =>
      `Het producttype "${value}" staat niet in Stamgegevens, of is daar uitgezet. Voeg het toe bij Instellingen → Stamgegevens en sla het artikel daarna opnieuw op.`,
    categories: (value) =>
      `De categorie "${value}" staat niet in Stamgegevens, of is daar uitgezet. Voeg hem toe bij Instellingen → Stamgegevens en sla het artikel daarna opnieuw op.`,
    colors: (value) =>
      `De kleur "${value}" staat niet in Stamgegevens, of is daar uitgezet. Kies een andere kleur, of voeg hem toe bij Instellingen → Stamgegevens.`,
    sizes: (value) =>
      `De maat "${value}" staat niet in Stamgegevens, of is daar uitgezet. Kies een andere maat, of voeg hem toe bij Instellingen → Stamgegevens.`,
    suppliers: (value) =>
      `De leverancier "${value}" bestaat niet. Kies een leverancier uit de lijst.`,
  };

  return (Object.keys(messages) as (keyof typeof missing)[]).flatMap((key) =>
    missing[key].map(messages[key]),
  );
}
