"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { addToCart } from "@/lib/portal/cart";
import styles from "../../../portal-app.module.css";

type Variant = {
  id: string;
  size: string;
  available: number;
  soldOut: boolean;
  price: number;
  inStock: number;
  preOrder: boolean;
  /** Bijv. "feb 2027" (al opgemaakt). */
  expected: string;
};

type Texts = {
  size: string;
  available: string;
  soldOut: string;
  addToCart: string;
  added: string;
  pieces: string;
  toCart: string;
  addedShort: string;
  chooseQuantity: string;
  delivery: string;
  inStock: string;
  preOrder: string;
};

/**
 * Aantallen per maat voor de gekozen kleur, en "In winkelmand". Meer dan het
 * getoonde aantal mag, als het getoonde aantal het maximum is dat we laten
 * zien; de server controleert bij het plaatsen wat er echt vrij is.
 */
export function OrderMatrix({
  organizationId,
  article,
  color,
  sizes,
  variants,
  maxVisible,
  language,
  texts,
}: {
  organizationId: string;
  article: { id: string; code: string; name: string; imageUrl: string };
  color: string;
  sizes: string[];
  variants: Variant[];
  maxVisible: number;
  language: "nl" | "en";
  texts: Texts;
}) {
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [added, setAdded] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const [hint, setHint] = useState(false);

  // Na toevoegen 1,5 seconde "Toegevoegd" op de knop, daarna weer normaal.
  useEffect(() => {
    if (!justAdded) return;
    const timer = window.setTimeout(() => setJustAdded(false), 1500);
    return () => window.clearTimeout(timer);
  }, [justAdded]);

  const money = (value: number) =>
    new Intl.NumberFormat(language === "en" ? "en-IE" : "nl-NL", {
      style: "currency",
      currency: "EUR",
    }).format(value);

  const chosen = variants
    .map((variant) => ({ variant, quantity: Math.max(0, Math.floor(Number(quantities[variant.id]) || 0)) }))
    .filter((item) => item.quantity > 0);
  const pieces = chosen.reduce((sum, item) => sum + item.quantity, 0);
  const amount = chosen.reduce((sum, item) => sum + item.quantity * item.variant.price, 0);

  function add() {
    if (!chosen.length) {
      setHint(true);
      return;
    }
    setHint(false);
    addToCart(
      organizationId,
      chosen.map(({ variant, quantity }) => ({
        variantId: variant.id,
        productId: article.id,
        code: article.code,
        name: article.name,
        color,
        size: variant.size,
        quantity,
        price: variant.price,
        imageUrl: article.imageUrl,
      })),
    );
    setQuantities({});
    setAdded(true);
    setJustAdded(true);
  }

  return (
    <div>
      <div className={styles.matrixWrap}>
        <table className={styles.matrix}>
          <thead>
            <tr>
              <th>{texts.size}</th>
              {sizes.map((size) => (
                <th key={size}>{size}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{texts.pieces}</td>
              {sizes.map((size) => {
                const variant = variants.find((item) => item.size === size);
                if (!variant) return <td key={size} className={styles.cellMissing}>–</td>;
                if (variant.soldOut) return <td key={size} className={styles.cellSoldOut}>{texts.soldOut}</td>;
                const limited = variant.available < maxVisible;
                return (
                  <td key={size}>
                    <input
                      className={styles.qtyInput}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={limited ? variant.available : undefined}
                      value={quantities[variant.id] ?? ""}
                      aria-label={`${texts.pieces} ${size}`}
                      onChange={(event) => {
                        setAdded(false);
                        setHint(false);
                        let value = event.target.value.replace(/\D/g, "");
                        if (limited && Number(value) > variant.available) value = String(variant.available);
                        setQuantities((current) => ({ ...current, [variant.id]: value }));
                      }}
                    />
                  </td>
                );
              })}
            </tr>
            <tr>
              <td className={styles.muted}>{texts.available}</td>
              {sizes.map((size) => {
                const variant = variants.find((item) => item.size === size);
                return (
                  <td key={size} className={styles.muted}>
                    {variant && !variant.soldOut ? variant.available : ""}
                  </td>
                );
              })}
            </tr>
            <tr>
              <td className={styles.muted}>{texts.delivery}</td>
              {sizes.map((size) => {
                const variant = variants.find((item) => item.size === size);
                if (!variant || variant.soldOut) return <td key={size} />;
                // Ligt er iets, dan "op voorraad"; alleen besteld: pre-order.
                const inStock = variant.inStock > 0;
                return (
                  <td key={size}>
                    <span className={`${styles.stockTag} ${inStock ? styles.stockIn : styles.stockPre}`}>
                      {inStock ? texts.inStock : texts.preOrder}
                    </span>
                    {!inStock && variant.expected && (
                      <span className={styles.stockWhen}>{variant.expected}</span>
                    )}
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>

      <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 14, flexWrap: "wrap" }}>
        <button
          className={`${styles.button} ${justAdded ? styles.buttonAdded : ""}`}
          type="button"
          onClick={add}
        >
          {justAdded
            ? `✓ ${texts.addedShort}`
            : `${texts.addToCart}${pieces > 0 ? ` · ${pieces} ${texts.pieces} · ${money(amount)}` : ""}`}
        </button>
        {hint && (
          <span className={styles.muted} role="status">
            {texts.chooseQuantity}
          </span>
        )}
        {added && !hint && (
          <span className={styles.muted} role="status">
            {texts.added}{" "}
            <Link className={styles.tableLink} href="/portal/winkelmand">
              {texts.toCart}
            </Link>
          </span>
        )}
      </div>
    </div>
  );
}
