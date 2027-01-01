"use client";

import type { Product, ProductVariant } from "@/lib/articles";
import { isActiveVariant } from "@/lib/variant-activity";
import styles from "./product-detail.module.css";

const euro = (value: number) =>
  new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(Number(value) || 0);

/** Prijs van een kleur: één bedrag, of "van – tot" als de maten verschillen. */
function priceRange(variants: ProductVariant[], pick: (variant: ProductVariant) => number) {
  const values = [...new Set(variants.map(pick).map((value) => Math.round((Number(value) || 0) * 100) / 100))].sort(
    (a, b) => a - b,
  );
  if (!values.length) return "—";
  return values.length === 1 ? euro(values[0]) : `${euro(values[0])} – ${euro(values[values.length - 1])}`;
}

/**
 * Varianten als matrix, zoals op de order: per kleur één regel, de maten
 * naast elkaar. Per maat de beschikbare voorraad groot, daaronder fysiek en
 * gereserveerd, en of er een barcode is.
 */
export function VariantMatrix({
  product,
  hasBarcode,
  onBarcode,
}: {
  product: Product;
  hasBarcode: (variantId: string) => boolean;
  onBarcode: (variantId: string) => void;
}) {
  const present = [...new Set(product.variants.map((variant) => variant.size))];
  const sizes = [
    ...product.sizes.filter((size) => present.includes(size)),
    ...present.filter((size) => !product.sizes.includes(size)),
  ];
  const colors = [...new Set(product.variants.map((variant) => variant.color))].sort((a, b) => {
    // Kleuren die aan staan eerst, in de volgorde van het artikel.
    const ia = product.colors.indexOf(a);
    const ib = product.colors.indexOf(b);
    return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib) || a.localeCompare(b, "nl");
  });

  if (!product.variants.length) {
    return <p className={styles.matrixEmpty}>Nog geen varianten.</p>;
  }

  return (
    <div className="table-wrapper">
      <table className={`data-table ${styles.variantMatrix}`}>
        <thead>
          <tr>
            <th>Artikel</th>
            <th>Kleur</th>
            {sizes.map((size) => (
              <th key={size} className={styles.matrixSize}>
                {size}
              </th>
            ))}
            <th className="table-number">Totaal</th>
            <th className="table-number">Kostprijs</th>
            <th className="table-number">Verkoopprijs</th>
            <th className="table-number">Adviesprijs</th>
          </tr>
        </thead>
        <tbody>
          {colors.map((color) => {
            const variants = product.variants.filter((variant) => variant.color === color);
            const active = variants.filter((variant) => isActiveVariant(product, variant));
            const colorInactive = active.length === 0;
            const code = variants.find((variant) => variant.colorCode)?.colorCode ?? "";
            const totalAvailable = active.reduce(
              (sum, variant) => sum + (variant.physicalStock - variant.reservedStock),
              0,
            );
            const totalPhysical = active.reduce((sum, variant) => sum + variant.physicalStock, 0);
            return (
              <tr key={color} className={colorInactive ? styles.inactiveVariant : undefined}>
                <td className={styles.matrixArticle}>{code ? `${product.code}-${code}` : product.code}</td>
                <td className="table-primary">
                  {color}
                  {colorInactive && <div className={styles.inactiveLabel}>Uitgezet · staat nog op orders</div>}
                </td>
                {sizes.map((size) => {
                  const variant = variants.find((item) => item.size === size);
                  if (!variant) {
                    return (
                      <td key={size} className={styles.matrixCell}>
                        <span className={styles.matrixMissing}>–</span>
                      </td>
                    );
                  }
                  const inactive = !isActiveVariant(product, variant);
                  const available = variant.physicalStock - variant.reservedStock;
                  const barcode = hasBarcode(variant.id);
                  return (
                    <td
                      key={size}
                      className={`${styles.matrixCell} ${inactive ? styles.matrixInactive : ""}`}
                      title={`${variant.sku} · fysiek ${variant.physicalStock} · gereserveerd ${variant.reservedStock}`}
                    >
                      <span className={available > 0 ? styles.matrixQty : styles.matrixQtyZero}>{available}</span>
                      <span className={styles.matrixSub}>
                        fys {variant.physicalStock} · res {variant.reservedStock}
                      </span>
                      {!inactive && (
                        <button
                          type="button"
                          className={barcode ? styles.matrixBarcodeOk : styles.matrixBarcodeAdd}
                          onClick={() => onBarcode(variant.id)}
                          title={barcode ? "Barcode bekijken" : "Barcode toevoegen"}
                          aria-label={`${barcode ? "Barcode bekijken" : "Barcode toevoegen"} voor ${variant.sku}`}
                        >
                          {barcode ? "EAN ✓" : "+ EAN"}
                        </button>
                      )}
                    </td>
                  );
                })}
                <td className="table-number">
                  <span className={styles.matrixQty}>{totalAvailable}</span>
                  <span className={styles.matrixSub}>fys {totalPhysical}</span>
                </td>
                <td className="table-number">{colorInactive ? "—" : priceRange(active, (v) => v.totalCost)}</td>
                <td className="table-number">{colorInactive ? "—" : priceRange(active, (v) => v.wholesalePrice)}</td>
                <td className="table-number">{colorInactive ? "—" : priceRange(active, (v) => v.recommendedRetailPrice)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className={styles.matrixLegend}>
        Per maat: beschikbaar, daaronder fysiek (fys) en gereserveerd (res). Kies &ldquo;Per SKU&rdquo; voor SKU&apos;s
        en verpakking.
      </p>
    </div>
  );
}
