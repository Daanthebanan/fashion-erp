"use client";

import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/ui/page-header";
import styles from "../inkoop/totaal/purchase-totals.module.css";

type AvailabilityVariant = {
  color: string;
  colorCode: string;
  size: string;
  physicalStock: number;
  reservedStock: number;
  availableStock: number;
  openToBuy: number;
};

type AvailabilityProduct = {
  id: string;
  code: string;
  name: string;
  collection: string;
  category: string;
  status: string;
  sizes: string[];
  variants: AvailabilityVariant[];
};

type View = "available" | "all";
type Delivery = "" | "voorraad" | "preorder";

const sizeOrder = ["XXXS", "XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL"];

function sortSizes(values: string[]) {
  return [...values].sort((a, b) => {
    const aIndex = sizeOrder.indexOf(a.toUpperCase());
    const bIndex = sizeOrder.indexOf(b.toUpperCase());
    if (aIndex !== -1 && bIndex !== -1) return aIndex - bIndex;
    if (aIndex !== -1) return -1;
    if (bIndex !== -1) return 1;
    return a.localeCompare(b, "nl", { numeric: true });
  });
}

// Wat er nog verkocht kan worden: open-to-buy (ingekocht min verkocht),
// en als er geen inkoop is de vrije voorraad.
function sellable(variant: AvailabilityVariant) {
  return Math.max(variant.openToBuy, variant.availableStock, 0);
}

export default function AvailabilityPage() {
  const [products, setProducts] = useState<AvailabilityProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [collection, setCollection] = useState("");
  const [search, setSearch] = useState("");
  const [view, setView] = useState<View>("available");
  const [delivery, setDelivery] = useState<Delivery>("");

  useEffect(() => {
    async function load() {
      try {
        const response = await fetch("/api/availability", { cache: "no-store" });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Beschikbaarheid ophalen mislukt.");
        setProducts(Array.isArray(body) ? body : []);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Beschikbaarheid ophalen mislukt.");
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, []);

  const collections = useMemo(
    () => [...new Set(products.map((product) => product.collection).filter(Boolean))].sort(),
    [products],
  );

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();

    return products
      .filter((product) => product.status !== "Inactief")
      .filter((product) => !collection || product.collection === collection)
      .flatMap((product) => {
        const colors = [...new Set(product.variants.map((variant) => variant.color))];
        return colors.map((color) => {
          const variants = product.variants.filter((variant) => variant.color === color);
          const bySize = Object.fromEntries(variants.map((variant) => [variant.size, variant]));
          return {
            key: `${product.id}__${color}`,
            product,
            color,
            colorCode: variants[0]?.colorCode ?? "",
            bySize,
            total: variants.reduce((sum, variant) => sum + sellable(variant), 0),
            stock: variants.reduce((sum, variant) => sum + variant.availableStock, 0),
          };
        });
      })
      .filter(
        (row) =>
          !term ||
          `${row.product.code} ${row.product.name} ${row.color}`.toLowerCase().includes(term),
      )
      .filter((row) => view === "all" || row.total > 0)
      // Op voorraad: er ligt nu iets. Pre-order: alleen nog te leveren uit inkoop.
      .filter(
        (row) =>
          !delivery ||
          (delivery === "voorraad" ? row.stock > 0 : row.total > row.stock),
      )
      .sort(
        (a, b) =>
          a.product.name.localeCompare(b.product.name, "nl") ||
          a.color.localeCompare(b.color, "nl"),
      );
  }, [products, collection, search, view, delivery]);

  const sizes = useMemo(
    () => sortSizes([...new Set(rows.flatMap((row) => Object.keys(row.bySize)))]),
    [rows],
  );

  const totalSellable = rows.reduce((sum, row) => sum + row.total, 0);
  const totalStock = rows.reduce((sum, row) => sum + row.stock, 0);

  return (
    <div className={styles.page}>
      <PageHeader
        eyebrow="Voorraad"
        title="Beschikbaarheid"
        description="Per artikel, kleur en maat hoeveel er nog te verkopen is. Op voorraad = direct leverbaar; de rest komt uit lopende inkoop."
      />

      <section className={`content-card ${styles.filters}`}>
        <label>
          Weergave
          <select value={view} onChange={(event) => setView(event.target.value as View)}>
            <option value="available">Nog te verkopen</option>
            <option value="all">Alle artikelen</option>
          </select>
        </label>
        <label>
          Beschikbaarheid
          <select value={delivery} onChange={(event) => setDelivery(event.target.value as Delivery)}>
            <option value="">Alles</option>
            <option value="voorraad">Op voorraad</option>
            <option value="preorder">Pre-order</option>
          </select>
        </label>
        <label>
          Collectie / seizoen
          <select value={collection} onChange={(event) => setCollection(event.target.value)}>
            <option value="">Alle collecties</option>
            {collections.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <label>
          Zoeken
          <input
            className="input"
            style={{ minHeight: 38, padding: "6px 10px", border: "1px solid #cbd6e4", borderRadius: 4 }}
            value={search}
            placeholder="Artikel, nummer of kleur..."
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </section>

      {error && <div className={styles.error}>{error}</div>}

      <section className="metric-grid">
        <article className="metric-card">
          <div className="metric-label">Nog te verkopen</div>
          <div className="metric-value">{totalSellable}</div>
          <div className="metric-detail">stuks in {rows.length} artikelkleuren</div>
        </article>
        <article className="metric-card">
          <div className="metric-label">Direct leverbaar</div>
          <div className="metric-value">{totalStock}</div>
          <div className="metric-detail">stuks op voorraad</div>
        </article>
      </section>

      <section className="content-card">
        {loading ? (
          <div className={styles.empty}>Beschikbaarheid laden…</div>
        ) : rows.length === 0 ? (
          <div className={styles.empty}>Geen artikelen gevonden.</div>
        ) : (
          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Artikel</th>
                  <th>Kleur</th>
                  <th>Collectie</th>
                  {sizes.map((size) => (
                    <th key={size} className="table-number">
                      {size}
                    </th>
                  ))}
                  <th className="table-number">Totaal</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key}>
                    <td>
                      <div className="table-primary">{row.product.name}</div>
                      <div className={styles.meta}>{row.product.code}</div>
                    </td>
                    <td>
                      {row.colorCode ? `${row.colorCode} ` : ""}
                      {row.color}
                      {row.total > 0 && (
                        <div>
                          <span
                            style={{
                              display: "inline-block",
                              marginTop: 4,
                              borderRadius: 3,
                              padding: "1px 6px",
                              fontSize: 11,
                              fontWeight: 600,
                              background: row.total <= 10 ? "#e8860c" : row.stock > 0 ? "#e7f5ec" : "#111111",
                              color: row.total <= 10 ? "#ffffff" : row.stock > 0 ? "#146c3a" : "#ffffff",
                            }}
                          >
                            {row.total <= 10 ? "Bijna uitverkocht" : row.stock > 0 ? "Op voorraad" : "Pre-order"}
                          </span>
                        </div>
                      )}
                    </td>
                    <td>{row.product.collection}</td>
                    {sizes.map((size) => {
                      const variant = row.bySize[size];
                      if (!variant) {
                        return (
                          <td key={size} className="table-number">
                            –
                          </td>
                        );
                      }
                      const value = sellable(variant);
                      return (
                        <td
                          key={size}
                          className="table-number"
                          title={`Op voorraad: ${variant.availableStock} · uit inkoop: ${Math.max(variant.openToBuy, 0)}`}
                        >
                          <strong style={{ color: value > 0 ? "#218a5a" : "#87919e" }}>{value}</strong>
                          {variant.availableStock > 0 && (
                            <div className={styles.meta}>{variant.availableStock} op voorraad</div>
                          )}
                        </td>
                      );
                    })}
                    <td className="table-number">
                      <strong>{row.total}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
