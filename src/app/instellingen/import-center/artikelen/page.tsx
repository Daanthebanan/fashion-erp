"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { AppIcon } from "@/components/ui/app-icon";
import { PageHeader } from "@/components/ui/page-header";
import {
  addProduct,
  generateArticleNumber,
  getStoredProducts,
  type ProductInput,
} from "@/lib/articles";
import { getPricingDefaults } from "@/lib/company-settings";
import { calculatePricing } from "@/lib/pricing-engine";
import {
  getBrands,
  getCategories,
  deriveCategoryFromProductType,
  getCollections,
  getProductTypes,
  resolveColor,
} from "@/lib/master-data";
import { fetchSuppliers } from "@/lib/suppliers";
import { validateImportMasterData, formatMasterDataErrors } from "@/lib/import-validation";
import { parseCsv, parseXlsx } from "./xlsx-parser";
import styles from "./article-import.module.css";

type Row = Record<string, string | number>;
type Step = 1 | 2 | 3 | 4;
type PreviewStatus = "ready" | "completed" | "error";

type ImportResult = {
  added: number;
  skipped: number;
  completed: number;
  errors: string[];
  completions: Record<string, number>;
};

type PreviewRow = {
  rowNumber: number;
  articleCode: string;
  productName: string;
  collection: string;
  garmentType: string;
  category: string;
  color: string;
  size: string;
  supplier: string;
  ean: string;
  purchasePrice: number;
  status: PreviewStatus;
  errors: string[];
  completions: string[];
};

const fields = [
  [
    "code",
    "Artikelnummer",
    false,
    ["artikelnummer", "artikelcode", "article number", "product code", "sku"],
  ],
  ["productName", "Productnaam", true, ["productnaam", "product name", "naam"]],
  ["brand", "Merk", false, ["merk", "brand"]],
  [
    "collection",
    "Collectie",
    false,
    ["collectie", "collection", "season", "seizoen"],
  ],
  [
    "garmentType",
    "Producttype",
    false,
    ["producttype", "product type", "artikeltype", "garment type", "type"],
  ],
  ["category", "Categorie", false, ["categorie", "category"]],
  // Kleur en maat zijn optioneel: die kies je na de import per artikel.
  // Oude bestanden met een kleur en maat per regel blijven werken.
  ["color", "Kleur", false, ["kleur", "color", "colour"]],
  ["colorCode", "Kleurcode", false, ["kleurcode", "color code"]],
  ["size", "Maat", false, ["maat", "size"]],
  ["supplier", "Leverancier", false, ["leverancier", "supplier"]],
  [
    "supplierSku",
    "Leveranciersartikelnummer",
    false,
    ["leveranciersartikelnummer", "supplier sku"],
  ],
  [
    "purchasePrice",
    "Inkoopprijs",
    false,
    ["inkoopprijs", "kostprijs", "purchase price", "cost price", "cost"],
  ],
  ["salesPrice", "Verkoopprijs", false, ["verkoopprijs", "sales price"]],
  ["markup", "Markup", false, ["markup", "factor"]],
  ["vat", "BTW-percentage", false, ["btw-percentage", "btw", "vat"]],
  ["ean", "EAN", false, ["ean", "barcode", "gtin"]],
  ["stock", "Voorraad", false, ["voorraad", "stock"]],
  [
    "stockLocation",
    "Voorraadlocatie",
    false,
    ["voorraadlocatie", "location"],
  ],
  ["active", "Actief", false, ["actief", "active", "status"]],
  ["description", "Omschrijving", false, ["omschrijving", "description"]],
  [
    "imageUrl",
    "Afbeeldings-URL",
    false,
    ["afbeeldings-url", "image url", "afbeelding"],
  ],
] as const;

const norm = (value: string) =>
  value
    .toLowerCase()
    .replace(/\*/g, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const text = (
  row: Row,
  mapping: Record<string, string>,
  key: string,
) => String(row[mapping[key]] ?? "").trim();

const normalizeCode = (value: string) => value.trim().toUpperCase();
const normalizeEan = (value: string) => value.replace(/\s+/g, "");

function parseLocalizedNumber(value: string) {
  const raw = value
    .trim()
    .replace(/\s/g, "")
    .replace(/[€$£]/g, "");

  if (!raw) {
    return { value: 0, valid: true };
  }

  const commaIndex = raw.lastIndexOf(",");
  const dotIndex = raw.lastIndexOf(".");
  let normalized = raw;

  if (commaIndex >= 0 && dotIndex >= 0) {
    if (commaIndex > dotIndex) {
      normalized = raw.replace(/\./g, "").replace(",", ".");
    } else {
      normalized = raw.replace(/,/g, "");
    }
  } else if (commaIndex >= 0) {
    const decimals = raw.length - commaIndex - 1;
    normalized =
      decimals === 3 && commaIndex > 0
        ? raw.replace(/,/g, "")
        : raw.replace(",", ".");
  } else if (dotIndex >= 0) {
    const decimals = raw.length - dotIndex - 1;
    normalized =
      decimals === 3 && dotIndex > 0
        ? raw.replace(/\./g, "")
        : raw;
  }

  const parsed = Number(normalized);

  return {
    value: Number.isFinite(parsed) ? parsed : 0,
    valid: Number.isFinite(parsed),
  };
}

function truthy(value: string) {
  return !["nee", "no", "false", "0", "inactief"].includes(norm(value));
}

type NamedItem = { name: string; code: string };

function findByNameOrCode(items: NamedItem[], value: string) {
  const needle = norm(value);
  if (!needle) return undefined;

  return items.find(
    (item) => norm(item.name) === needle || norm(item.code) === needle,
  );
}

const TEMPLATE_HEADERS = [
  "Artikelnummer",
  "Productnaam*",
  "Merk",
  "Collectie",
  "Producttype",
  "Leverancier",
  "Leveranciersartikelnummer",
  "Inkoopprijs",
  "Verkoopprijs",
  "Markup",
  "BTW-percentage",
  "Actief",
  "Omschrijving",
  "Afbeeldings-URL",
];

const TEMPLATE_ROWS = 1000;

// Herkenning van de voorbeeldregel in het sjabloon; die wordt bij de
// import overgeslagen.
const EXAMPLE_MARKER = "Voorbeeldregel";

const TEMPLATE_EXAMPLE_ROW: (string | number)[] = [
  "",
  "Helena",
  "Jouw merk",
  "AW27",
  "Blazer",
  "LUMA s.r.l",
  78791,
  24,
  "",
  2.8,
  21,
  "Ja",
  `${EXAMPLE_MARKER}: overschrijf of verwijder deze regel. Artikelnummer leeg = automatisch.`,
  "",
];

function isExampleRow(row: Row) {
  return Object.values(row).some((value) =>
    String(value ?? "")
      .trim()
      .toLowerCase()
      .startsWith(EXAMPLE_MARKER.toLowerCase()),
  );
}

function escapeXml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * SheetJS (community) schrijft geen gegevensvalidatie. We voegen daarom
 * zelf keuzelijsten toe aan het werkblad Artikelen, die verwijzen naar de
 * lijsten op het tabblad Keuzelijsten.
 */
function addDropdowns(
  file: Uint8Array,
  validations: { column: string; listColumn: string; count: number }[],
) {
  const entries = unzipSync(file);
  const path = "xl/worksheets/sheet1.xml";
  const xml = strFromU8(entries[path]);
  const items = validations
    .filter((item) => item.count > 0)
    .map(
      (item) =>
        `<dataValidation type="list" allowBlank="1" showErrorMessage="1" ` +
        `errorTitle="${escapeXml("Ongeldige waarde")}" ` +
        `error="${escapeXml("Kies een waarde uit de keuzelijst.")}" ` +
        `sqref="${item.column}2:${item.column}${TEMPLATE_ROWS}">` +
        `<formula1>Keuzelijsten!$${item.listColumn}$2:$${item.listColumn}$${item.count + 1}</formula1>` +
        `</dataValidation>`,
    );

  let sheet = xml;

  if (items.length) {
    sheet = sheet.replace(
      "</sheetData>",
      `</sheetData><dataValidations count="${items.length}">${items.join("")}</dataValidations>`,
    );
  }

  // Opmaak: kopregel blauw met witte vette letters (stijl 1), de
  // voorbeeldregel cursief en grijs (stijl 2).
  sheet = sheet
    .replace(/<row r="1"([^>]*)>([\s\S]*?)<\/row>/, (_match, attrs, cells) =>
      `<row r="1"${attrs}>${String(cells).replace(/<c r="([A-Z]+1)"/g, '<c r="$1" s="1"')}</row>`,
    )
    .replace(/<row r="2"([^>]*)>([\s\S]*?)<\/row>/, (_match, attrs, cells) =>
      `<row r="2"${attrs}>${String(cells).replace(/<c r="([A-Z]+2)"/g, '<c r="$1" s="2"')}</row>`,
    );
  entries[path] = strToU8(sheet);

  const stylesPath = "xl/styles.xml";
  const styles = strFromU8(entries[stylesPath])
    .replace(/<fonts count="(\d+)">([\s\S]*?)<\/fonts>/, (_match, count, fonts) =>
      `<fonts count="${Number(count) + 2}">${fonts}` +
      `<font><b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>` +
      `<font><i/><sz val="12"/><color rgb="FF4B5B72"/><name val="Calibri"/><family val="2"/></font>` +
      `</fonts>`,
    )
    .replace(/<fills count="(\d+)">([\s\S]*?)<\/fills>/, (_match, count, fills) =>
      `<fills count="${Number(count) + 1}">${fills}` +
      `<fill><patternFill patternType="solid"><fgColor rgb="FF0875C1"/><bgColor indexed="64"/></patternFill></fill>` +
      `</fills>`,
    )
    .replace(/<cellXfs count="(\d+)">([\s\S]*?)<\/cellXfs>/, (_match, count, xfs) =>
      `<cellXfs count="${Number(count) + 2}">${xfs}` +
      `<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>` +
      `<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
      `</cellXfs>`,
    );
  entries[stylesPath] = strToU8(styles);

  return zipSync(entries);
}

/**
 * Maakt het importsjabloon met de actuele stamgegevens als keuzelijsten,
 * zodat producttype, categorie, collectie, merk en leverancier altijd
 * kloppen.
 */
async function downloadTemplate() {
  const workbook = XLSX.utils.book_new();

  const articles = XLSX.utils.aoa_to_sheet([
    TEMPLATE_HEADERS,
    TEMPLATE_EXAMPLE_ROW,
  ]);
  articles["!cols"] = TEMPLATE_HEADERS.map((header) => ({
    wch: header === "Omschrijving" ? 70 : Math.max(14, header.length + 2),
  }));
  XLSX.utils.book_append_sheet(workbook, articles, "Artikelen");

  const explanation = XLSX.utils.aoa_to_sheet([
    ["STiTch artikelimport", "Vul het tabblad Artikelen in: één regel per artikel."],
    ["Verplicht", "Alleen Productnaam."],
    ["Voorbeeldregel", "Regel 2 (cursief) is een voorbeeld en wordt bij de import overgeslagen. Overschrijf of verwijder die gerust."],
    ["Keuzelijsten", "Merk, Collectie, Producttype, Leverancier, BTW-percentage en Actief kies je uit een keuzelijst in de cel. Andere waarden worden geweigerd."],
    ["Categorie", "Vul je niet in: die volgt automatisch uit het producttype (zie tabblad Keuzelijsten)."],
    ["Kleuren en maten", "Staan niet in dit bestand. Die vink je na de import per artikel aan via Bewerken."],
    ["Producttype", "De code van het producttype komt in het artikelnummer; vul het daarom bij voorkeur nu al in."],
    ["Nieuwe waarde nodig?", "Voeg die eerst toe in Instellingen → Stamgegevens en download daarna een nieuw sjabloon."],
    ["Artikelnummer", "Optioneel. Laat leeg om STiTch het nummer te laten maken uit collectie + producttype."],
    ["Verkoopprijs / markup", "Vul één van beide in. Bij alleen markup berekent STiTch de verkoopprijs vanuit de inkoopprijs."],
    ["Actief", "Leeg betekent Ja."],
  ]);
  explanation["!cols"] = [{ wch: 22 }, { wch: 110 }];
  XLSX.utils.book_append_sheet(workbook, explanation, "Uitleg");

  const productTypes = [...getProductTypes()].sort((left, right) =>
    left.code.localeCompare(right.code, "nl", { numeric: true }),
  );
  const productTypeCategories = productTypes.map(
    (item) => deriveCategoryFromProductType(item.name) ?? "",
  );
  const collections = getCollections();
  const brands = getBrands().map((item) => item.name);
  const suppliers = (await fetchSuppliers().catch(() => []))
    .map((item) => item.companyName)
    .filter(Boolean)
    .sort((left, right) => left.localeCompare(right, "nl"));
  const vatRates = [21, 9, 0];
  const activeOptions = ["Ja", "Nee"];

  // Kolommen op het tabblad Keuzelijsten.
  const listColumns: [string, (string | number)[]][] = [
    ["Producttype", productTypes.map((item) => item.name)],
    ["Producttype code", productTypes.map((item) => item.code)],
    ["Categorie (automatisch)", productTypeCategories],
    ["", []],
    ["Collectie code", collections.map((item) => item.code)],
    ["Collectie", collections.map((item) => item.name)],
    ["", []],
    ["Merk", brands],
    ["", []],
    ["Leverancier", suppliers],
    ["", []],
    ["BTW-percentage", vatRates],
    ["", []],
    ["Actief", activeOptions],
  ];
  const height = Math.max(...listColumns.map(([, values]) => values.length));
  const lists: (string | number)[][] = [listColumns.map(([title]) => title)];

  for (let index = 0; index < height; index += 1) {
    lists.push(listColumns.map(([, values]) => values[index] ?? ""));
  }

  const listSheet = XLSX.utils.aoa_to_sheet(lists);
  listSheet["!cols"] = listColumns.map(([title]) => ({
    wch: title ? Math.max(16, title.length + 4) : 3,
  }));
  XLSX.utils.book_append_sheet(workbook, listSheet, "Keuzelijsten");

  const file = XLSX.write(workbook, {
    bookType: "xlsx",
    type: "array",
  }) as ArrayBuffer;

  // Kolomletters op Artikelen (zie TEMPLATE_HEADERS) → lijst op Keuzelijsten.
  const withDropdowns = addDropdowns(new Uint8Array(file), [
    { column: "C", listColumn: "H", count: brands.length },
    { column: "D", listColumn: "E", count: collections.length },
    { column: "E", listColumn: "A", count: productTypes.length },
    { column: "F", listColumn: "J", count: suppliers.length },
    { column: "K", listColumn: "L", count: vatRates.length },
    { column: "L", listColumn: "N", count: activeOptions.length },
  ]);

  const blob = new Blob([withDropdowns.slice().buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "STiTch-artikelimport-template.xlsx";
  anchor.click();
  URL.revokeObjectURL(url);
}

function incrementCounter(
  current: Record<string, number>,
  key: string,
) {
  current[key] = (current[key] ?? 0) + 1;
}

function buildPreview(
  rows: Row[],
  mapping: Record<string, string>,
): PreviewRow[] {
  const products = getStoredProducts();
  const productTypes = getProductTypes();
  const categories = getCategories();

  const usedCodes = new Set(
    products.map((product) => normalizeCode(product.code)),
  );

  const usedEans = new Set(
    products.flatMap((product) =>
      product.variants
        .map((variant) => variant.ean)
        .filter((ean): ean is string => Boolean(ean))
        .map(normalizeEan),
    ),
  );

  return rows.map((row, index) => {
    const errors: string[] = [];
    const completions: string[] = [];

    const productName = text(row, mapping, "productName");
    const color = text(row, mapping, "color");
    const size = text(row, mapping, "size");
    const supplier = text(row, mapping, "supplier");
    const suppliedCollection = text(row, mapping, "collection");
    const suppliedGarmentType = text(row, mapping, "garmentType");
    const productType = findByNameOrCode(productTypes, suppliedGarmentType);
    const collection = suppliedCollection || "XXXX";
    const garmentType = productType?.name || suppliedGarmentType || "XX";
    const suppliedCode = normalizeCode(text(row, mapping, "code"));
    const ean = normalizeEan(text(row, mapping, "ean"));

    const masterDataValidation =
      validateImportMasterData({
        brand: text(row, mapping, "brand"),
        color,
        size,
        category: text(row, mapping, "category"),
        productType: suppliedGarmentType,
        supplier,
        collection: suppliedCollection,
      });

    if (!masterDataValidation.valid) {
      errors.push(
        ...formatMasterDataErrors(
          masterDataValidation.missing,
        ),
      );
    }

    if (!productName) {
      errors.push("Productnaam ontbreekt.");
    }

    if (Boolean(color) !== Boolean(size)) {
      errors.push(
        "Vul kleur en maat allebei in, of laat ze allebei leeg en kies ze na de import.",
      );
    }

    const numericFields = [
      ["purchasePrice", "Inkoopprijs"],
      ["salesPrice", "Verkoopprijs"],
      ["markup", "Markup"],
      ["stock", "Voorraad"],
    ] as const;

    numericFields.forEach(([key, label]) => {
      const raw = text(row, mapping, key);

      if (raw && !parseLocalizedNumber(raw).valid) {
        errors.push(`${label} bevat geen geldig getal.`);
      }
    });

    let articleCode = suppliedCode;

    if (suppliedCode) {
      if (usedCodes.has(suppliedCode)) {
        errors.push(
          `Artikelcode ${suppliedCode} bestaat al of staat dubbel in het bestand.`,
        );
      } else {
        usedCodes.add(suppliedCode);
      }
    } else {
      articleCode = generateArticleNumber({
        collectionCode: suppliedCollection,
        productTypeCode: productType?.code ?? suppliedGarmentType,
        existingCodes: Array.from(usedCodes),
      });

      usedCodes.add(normalizeCode(articleCode));
      completions.push(`Artikelnummer automatisch aangemaakt: ${articleCode}.`);
    }

    if (!suppliedCollection) {
      completions.push("Collectie automatisch aangevuld met XXXX.");
    }

    if (!suppliedGarmentType) {
      completions.push("Geen producttype: artikelnummer krijgt XX.");
    }

    if (!text(row, mapping, "brand")) {
      completions.push("Merk automatisch aangevuld met Onbekend.");
    }

    if (ean) {
      if (usedEans.has(ean)) {
        errors.push(`EAN ${ean} bestaat al of staat dubbel in het bestand.`);
      } else {
        usedEans.add(ean);
      }
    }

    return {
      rowNumber: index + 2,
      articleCode,
      productName,
      collection,
      garmentType,
      category:
        deriveCategoryFromProductType(productType?.name) ??
        findByNameOrCode(categories, text(row, mapping, "category"))?.name ??
        text(row, mapping, "category"),
      color,
      size,
      supplier,
      ean,
      purchasePrice: parseLocalizedNumber(
        text(row, mapping, "purchasePrice"),
      ).value,
      status:
        errors.length > 0
          ? "error"
          : completions.length > 0
            ? "completed"
            : "ready",
      errors,
      completions: Array.from(new Set(completions)),
    };
  });
}

export default function ArticleImportPage() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>(1);
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<ImportResult | null>(null);

  const missing = useMemo(
    () =>
      fields.filter(
        ([key, , required]) => required && !mapping[key],
      ),
    [mapping],
  );

  const previewRows = useMemo(
    () => buildPreview(rows, mapping),
    [rows, mapping],
  );

  const stats = useMemo(
    () => ({
      total: previewRows.length,
      ready: previewRows.filter((row) => row.status === "ready").length,
      completed: previewRows.filter((row) => row.status === "completed").length,
      errors: previewRows.filter((row) => row.status === "error").length,
    }),
    [previewRows],
  );

  const completionSummary = useMemo(() => {
    const summary: Record<string, number> = {};

    rows.forEach((row) => {
      if (!text(row, mapping, "code")) {
        incrementCounter(summary, "Artikelnummer gegenereerd");
      }

      if (!text(row, mapping, "collection")) {
        incrementCounter(summary, "Collectie → XXXX");
      }

      if (!text(row, mapping, "garmentType")) {
        incrementCounter(summary, "Producttype → XX");
      }

      if (!text(row, mapping, "brand")) {
        incrementCounter(summary, "Merk → Onbekend");
      }
    });

    return summary;
  }, [rows, mapping]);

  async function handleFile(file?: File) {
    if (!file) {
      return;
    }

    const extension = file.name.split(".").pop()?.toLowerCase();

    if (extension !== "xlsx" && extension !== "csv") {
      setError("Gebruik een Excel-bestand (.xlsx) of CSV-bestand (.csv).");
      return;
    }

    try {
      const parsed =
        extension === "csv"
          ? parseCsv(await file.text())
          : await parseXlsx(await file.arrayBuffer());

      const parsedRows = parsed.filter((row) => !isExampleRow(row));

      if (!parsedRows.length) {
        throw new Error("Het bestand bevat geen regels.");
      }

      const newHeaders = Object.keys(parsed[0]);
      const automaticMapping: Record<string, string> = {};

      fields.forEach(([key, , , aliases]) => {
        const match = newHeaders.find((header) =>
          aliases.some((alias) => norm(alias) === norm(header)),
        );

        if (match) {
          automaticMapping[key] = match;
        }
      });

      setFileName(file.name);
      setRows(parsedRows);
      setHeaders(newHeaders);
      setMapping(automaticMapping);
      setError("");
      setResult(null);
      setStep(2);
    } catch {
      setError(
        "Het bestand kon niet worden gelezen. Controleer het sjabloon en probeer opnieuw.",
      );
    }
  }

  async function runImport() {
    setImporting(true);
    setError("");
    setProgress(0);

    const errors: string[] = [];
    const completions: Record<string, number> = {};
    let added = 0;
    let skipped = 0;
    let completed = 0;

    try {
      const defaults = getPricingDefaults();
      const suppliers = await fetchSuppliers();
      const supplierByName = new Map(
        suppliers.map((item) => [
          item.companyName.trim().toLowerCase(),
          item,
        ]),
      );

      for (let index = 0; index < rows.length; index += 1) {
        const row = rows[index];
        const preview = previewRows[index];

        if (preview.status === "error") {
          skipped += 1;
          errors.push(
            ...preview.errors.map(
              (message) => `Regel ${preview.rowNumber}: ${message}`,
            ),
          );
          continue;
        }

        const purchasePrice = parseLocalizedNumber(
          text(row, mapping, "purchasePrice"),
        ).value;
        const suppliedSalesPrice = parseLocalizedNumber(
          text(row, mapping, "salesPrice"),
        ).value;
        const suppliedMarkup = parseLocalizedNumber(
          text(row, mapping, "markup"),
        ).value;
        const stock = parseLocalizedNumber(
          text(row, mapping, "stock"),
        ).value;

        const pricing = calculatePricing(
          {
            supplierPurchasePrice: purchasePrice,
            brandMarkup: suppliedMarkup || defaults.brandMarkup,
            salesPrice: suppliedSalesPrice || undefined,
          },
          suppliedSalesPrice > 0 ? "sales-price" : "brand-markup",
          defaults,
        );

        const collection =
          text(row, mapping, "collection") || "XXXX";
        const garmentType =
          findByNameOrCode(
            getProductTypes(),
            text(row, mapping, "garmentType"),
          )?.name ??
          (text(row, mapping, "garmentType") || "XX");
        const category =
          deriveCategoryFromProductType(garmentType) ??
          findByNameOrCode(getCategories(), text(row, mapping, "category"))
            ?.name ??
          text(row, mapping, "category");
        const brand =
          text(row, mapping, "brand") || "Onbekend";
        const supplier = text(row, mapping, "supplier");
        const matchedSupplier = supplierByName.get(
          supplier.trim().toLowerCase(),
        );
        const importedColor = text(row, mapping, "color");
        const size = text(row, mapping, "size");
        const hasVariant = Boolean(importedColor && size);
        const colorMaster = hasVariant
          ? resolveColor(importedColor)
          : undefined;

        if (hasVariant && !colorMaster) {
          throw new Error(
            `Kleur "${importedColor}" bestaat niet in stamgegevens.`,
          );
        }

        const color = colorMaster?.name ?? "";
        const ean = normalizeEan(text(row, mapping, "ean"));

        const input: ProductInput = {
          code: preview.articleCode,
          name: text(row, mapping, "productName"),
          collection,
          category,
          supplier: matchedSupplier?.companyName ?? supplier,
          supplierId: matchedSupplier?.id ?? "",
          supplierProductCode: text(row, mapping, "supplierSku"),
          status: truthy(text(row, mapping, "active"))
            ? "Actief"
            : "Inactief",
          vatCode: "2V",
          brand,
          material: "",
          garmentType: garmentType === "XX" ? "" : garmentType,
          fit: "",
          colorFamily: color,
          seasonType: "Doorlopend",
          countryOfOrigin: "",
          description: text(row, mapping, "description"),
          purchasePrice: pricing.supplierPurchasePrice,
          wholesalePrice: pricing.salesPrice,
          shippingCosts: pricing.shippingCosts,
          otherCosts: pricing.otherCosts,
          totalCost: pricing.totalCost,
          brandMarkup: pricing.brandMarkup,
          recommendedRetailPrice: pricing.recommendedRetailPrice,
          retailerMarkup: pricing.retailerMarkup,
          // Zonder kleur/maat ontstaat het artikel zonder varianten;
          // kleuren en maten kies je daarna via Bewerken.
          colors: hasVariant ? [color] : [],
          sizes: hasVariant ? [size] : [],
          importedVariants: hasVariant
            ? [
                {
                  color,
                  size,
                  stock,
                  ean: ean || undefined,
                  supplierVariantCode:
                    text(row, mapping, "supplierSku") || undefined,
                },
              ]
            : [],
        };

        await addProduct(input);
        added += 1;

        if (preview.status === "completed") {
          completed += 1;

          if (!text(row, mapping, "code")) {
            incrementCounter(completions, "Artikelnummer gegenereerd");
          }

          if (!text(row, mapping, "collection")) {
            incrementCounter(completions, "Collectie → XXXX");
          }

          if (!text(row, mapping, "garmentType")) {
            incrementCounter(completions, "Producttype → XX");
          }

          if (!text(row, mapping, "brand")) {
            incrementCounter(completions, "Merk → Onbekend");
          }
        }

        setProgress(
          Math.round(((index + 1) / rows.length) * 100),
        );

        if (index % 20 === 0) {
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }

      const importResult: ImportResult = {
        added,
        skipped,
        completed,
        errors,
        completions,
      };

      setResult(importResult);

      const previousHistory = JSON.parse(
        window.localStorage.getItem(
          "fashion-erp-article-import-history-v1",
        ) || "[]",
      );

      window.localStorage.setItem(
        "fashion-erp-article-import-history-v1",
        JSON.stringify(
          [
            {
              id: `import-${Date.now()}`,
              fileName,
              createdAt: new Date().toISOString(),
              ...importResult,
            },
            ...previousHistory,
          ].slice(0, 100),
        ),
      );

      setProgress(100);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Importeren is mislukt.",
      );
    } finally {
      setImporting(false);
    }
  }

  function downloadLog() {
    if (!result) {
      return;
    }

    const completionLines = Object.entries(result.completions).map(
      ([label, count]) => `Automatisch aangevuld;${label};${count}`,
    );

    const lines = [
      "Resultaat;Aantal",
      `Toegevoegd;${result.added}`,
      `Automatisch aangevuld;${result.completed}`,
      `Overgeslagen;${result.skipped}`,
      "",
      "Aanvulling;Waarde;Aantal",
      ...completionLines,
      "",
      ...result.errors.map(
        (item) => `Fout;${item.replaceAll(";", ",")}`,
      ),
    ];

    const blob = new Blob(["\ufeff" + lines.join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");

    anchor.href = url;
    anchor.download = `STiTch-importlog-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    anchor.click();

    URL.revokeObjectURL(url);
  }

  return (
    <div>
      <PageHeader
        eyebrow="Import Center"
        title="Artikelen importeren"
        description="Upload, koppel, controleer en importeer artikelgegevens veilig in STiTch."
      />

      <div className={styles.steps}>
        {["Bestand", "Kolommen koppelen", "Controleren", "Importeren"].map(
          (label, index) => (
            <span
              key={label}
              className={step === index + 1 ? styles.activeStep : ""}
            >
              {index + 1}. {label}
            </span>
          ),
        )}
      </div>

      {step === 1 && (
        <>
          <section className={styles.templateCard}>
            <div className={styles.iconBox}>
              <AppIcon name="document" size={22} />
            </div>

            <div className={styles.templateText}>
              <h2>Gebruik het STiTch Excel-sjabloon</h2>
              <p>
                Het artikelnummer mag leeg blijven. STiTch gebruikt dan
                automatisch dezelfde nummergenerator als bij handmatig
                aanmaken.
              </p>
              <div className={styles.requiredFields}>
                Verplicht: productnaam. Kleuren en maten kies je na de
                import per artikel.
              </div>
            </div>

            <button
              className={styles.downloadButton}
              type="button"
              onClick={() => void downloadTemplate()}
            >
              Excel-sjabloon downloaden
            </button>
          </section>

          <section className={styles.uploadCard}>
            <div>
              <h2>Upload het ingevulde bestand</h2>
              <p>Ondersteunde bestanden: .xlsx en .csv</p>
            </div>

            <div
              className={styles.dropZone}
              onClick={() => inputRef.current?.click()}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                void handleFile(event.dataTransfer.files[0]);
              }}
            >
              <input
                ref={inputRef}
                className={styles.fileInput}
                type="file"
                accept=".xlsx,.csv"
                onChange={(event) =>
                  void handleFile(event.target.files?.[0])
                }
              />
              <span className={styles.uploadIcon}>
                <AppIcon name="clipboard" size={22} />
              </span>
              <strong>Sleep het bestand hierheen</strong>
              <span>of klik om een bestand te kiezen</span>
            </div>

            {error && <p className={styles.error}>{error}</p>}

            <div className={styles.actions}>
              <Link
                href="/instellingen/import-center"
                className={styles.secondaryButton}
              >
                Terug
              </Link>
            </div>
          </section>
        </>
      )}

      {step === 2 && (
        <section className={styles.uploadCard}>
          <div className={styles.sectionHeader}>
            <div>
              <h2>Kolommen koppelen</h2>
              <p>
                {fileName} · {rows.length} regels gevonden
              </p>
            </div>

            <button
              className={styles.textButton}
              onClick={() => setStep(1)}
            >
              Ander bestand
            </button>
          </div>

          <div className={styles.mappingTable}>
            <div className={styles.mappingHeader}>
              <div>STiTch-veld</div>
              <div>Kolom uit bestand</div>
              <div>Voorbeeld</div>
            </div>

            {fields.map(([key, label, required]) => {
              const selected = mapping[key] ?? "";

              return (
                <div className={styles.mappingRow} key={key}>
                  <div>
                    <strong>{label}</strong>
                    {required && (
                      <span className={styles.required}> *</span>
                    )}
                  </div>

                  <select
                    value={selected}
                    onChange={(event) =>
                      setMapping((current) => ({
                        ...current,
                        [key]: event.target.value,
                      }))
                    }
                  >
                    <option value="">Niet koppelen</option>
                    {headers.map((header) => (
                      <option key={header}>{header}</option>
                    ))}
                  </select>

                  <div className={styles.example}>
                    {selected
                      ? String(rows[0]?.[selected] ?? "—")
                      : "—"}
                  </div>
                </div>
              );
            })}
          </div>

          {missing.length > 0 && (
            <p className={styles.error}>
              Koppel eerst:{" "}
              {missing.map(([, label]) => label).join(", ")}.
            </p>
          )}

          <div className={styles.actions}>
            <button
              className={styles.secondaryButton}
              onClick={() => setStep(1)}
            >
              Terug
            </button>
            <button
              className={styles.primaryButton}
              disabled={missing.length > 0}
              onClick={() => setStep(3)}
            >
              Controleren <AppIcon name="arrowRight" size={15} />
            </button>
          </div>
        </section>
      )}

      {step === 3 && (
        <section className={styles.uploadCard}>
          <div>
            <h2>Import controleren</h2>
            <p>
              De artikelcodes en ingelezen kostprijzen worden vóór de import
              getoond. Alleen echte fouten blokkeren de verwerking.
            </p>
          </div>

          <div className={styles.summary}>
            <div>
              <strong>{stats.total}</strong>
              <span>Regels</span>
            </div>
            <div>
              <strong>{stats.ready}</strong>
              <span>Volledig</span>
            </div>
            <div>
              <strong>{stats.completed}</strong>
              <span>Aangevuld</span>
            </div>
            <div>
              <strong>{stats.errors}</strong>
              <span>Echte fouten</span>
            </div>
          </div>

          {Object.keys(completionSummary).length > 0 && (
            <div className={styles.errorList}>
              <strong>Automatisch aan te vullen</strong>
              {Object.entries(completionSummary).map(([label, count]) => (
                <div key={label}>
                  {label}: {count}
                </div>
              ))}
            </div>
          )}

          <div className={styles.previewWrap}>
            <table className={styles.preview}>
              <thead>
                <tr>
                  <th>Status</th>
                  <th>Artikelnummer</th>
                  <th>Productnaam</th>
                  <th>Collectie</th>
                  <th>Producttype</th>
                  <th>Categorie</th>
                  <th>Kleur</th>
                  <th>Maat</th>
                  <th>Kostprijs</th>
                  <th>EAN</th>
                </tr>
              </thead>

              <tbody>
                {previewRows.slice(0, 50).map((row) => (
                  <tr key={row.rowNumber}>
                    <td>
                      <span
                        className={
                          row.status === "error"
                            ? styles.bad
                            : row.status === "completed"
                              ? styles.warn
                              : styles.ok
                        }
                        title={[...row.errors, ...row.completions].join(" ")}
                      >
                        {row.status === "error"
                          ? "Fout"
                          : row.status === "completed"
                            ? "Aangevuld"
                            : "Gereed"}
                      </span>
                    </td>
                    <td>
                      <strong>{row.articleCode || "—"}</strong>
                    </td>
                    <td>{row.productName || "—"}</td>
                    <td>{row.collection}</td>
                    <td>{row.garmentType}</td>
                    <td>{row.category || "—"}</td>
                    <td>{row.color || "—"}</td>
                    <td>{row.size || "—"}</td>
                    <td>
                      {new Intl.NumberFormat("nl-NL", {
                        style: "currency",
                        currency: "EUR",
                      }).format(row.purchasePrice)}
                    </td>
                    <td>{row.ean || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {stats.errors > 0 && (
            <div className={styles.errorList}>
              {previewRows
                .filter((row) => row.status === "error")
                .slice(0, 12)
                .flatMap((row) =>
                  row.errors.map((message) => (
                    <div key={`${row.rowNumber}-${message}`}>
                      Regel {row.rowNumber}: {message}
                    </div>
                  )),
                )}
            </div>
          )}

          <div className={styles.actions}>
            <button
              className={styles.secondaryButton}
              onClick={() => setStep(2)}
            >
              Terug
            </button>
            <button
              className={styles.primaryButton}
              disabled={stats.errors > 0}
              onClick={() => setStep(4)}
            >
              Naar importeren <AppIcon name="arrowRight" size={15} />
            </button>
          </div>
        </section>
      )}

      {step === 4 && (
        <section className={styles.completeCard}>
          {!result ? (
            <>
              <span className={styles.completeIcon}>
                <AppIcon name="clipboard" size={28} />
              </span>
              <h2>{rows.length} artikelen klaarzetten</h2>
              <p>
                De artikelcodes uit de controle worden ongewijzigd opgeslagen.
              </p>

              {importing && (
                <div className={styles.progressTrack}>
                  <div
                    className={styles.progressBar}
                    style={{ width: `${progress}%` }}
                  />
                </div>
              )}

              {importing && (
                <div className={styles.progressLabel}>
                  {progress}% voltooid
                </div>
              )}

              {error && <p className={styles.error}>{error}</p>}

              <div className={styles.actions}>
                <button
                  className={styles.secondaryButton}
                  disabled={importing}
                  onClick={() => setStep(3)}
                >
                  Terug
                </button>
                <button
                  className={styles.primaryButton}
                  disabled={importing}
                  onClick={() => void runImport()}
                >
                  {importing ? "Importeren..." : "Import uitvoeren"}
                </button>
              </div>
            </>
          ) : (
            <>
              <span className={styles.completeIcon}>
                <AppIcon name="check" size={28} />
              </span>
              <h2>Import afgerond</h2>
              <p>
                {result.added} artikelen toegevoegd, {result.completed} regels
                automatisch aangevuld en {result.skipped} regels overgeslagen.
              </p>

              <div className={styles.summary}>
                <div>
                  <strong>{result.added}</strong>
                  <span>Toegevoegd</span>
                </div>
                <div>
                  <strong>{result.completed}</strong>
                  <span>Aangevuld</span>
                </div>
                <div>
                  <strong>{result.skipped}</strong>
                  <span>Overgeslagen</span>
                </div>
                <div>
                  <strong>{result.errors.length}</strong>
                  <span>Foutmeldingen</span>
                </div>
              </div>

              {result.errors.length > 0 && (
                <div className={styles.errorList}>
                  {result.errors.slice(0, 12).map((item) => (
                    <div key={item}>{item}</div>
                  ))}
                </div>
              )}

              <div className={styles.actions}>
                <button
                  className={styles.secondaryButton}
                  onClick={downloadLog}
                >
                  Importlog downloaden
                </button>
                <Link
                  className={styles.primaryButton}
                  href="/artikelen"
                >
                  Naar artikelen
                </Link>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
