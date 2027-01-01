"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { Product } from "@/lib/articles";
import type { PurchaseOrder } from "@/lib/purchasing";
import type { DeliveryToInvoice, SalesOrder } from "@/lib/sales";
import styles from "./dashboard-insights.module.css";

// Kleuren (gevalideerd op wit, zie dataviz-check): Stitch-blauw, goud, turquoise.
const SERIES = ["#0875c1", "#c98a2e", "#00a888"];
const OTHER = "#87919e";

const countedSales = (order: SalesOrder) =>
  order.status !== "Concept" && order.status !== "Geannuleerd";

function money(value: number) {
  return new Intl.NumberFormat("nl-NL", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  }).format(value);
}

function number(value: number) {
  return new Intl.NumberFormat("nl-NL").format(value);
}

function lineValue(line: SalesOrder["lines"][number]) {
  return (
    line.quantity * line.unitPrice * (1 - (line.discountPercentage || 0) / 100)
  );
}

// ISO-week (maandag als start) als sorteersleutel en label.
function weekKey(dateValue: string) {
  const date = new Date(`${dateValue.slice(0, 10)}T12:00:00`);
  const day = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - day + 3);
  const firstThursday = new Date(date.getFullYear(), 0, 4);
  const week =
    1 +
    Math.round(
      ((date.getTime() - firstThursday.getTime()) / 86400000 -
        3 +
        ((firstThursday.getDay() + 6) % 7)) /
        7,
    );
  return {
    key: `${date.getFullYear()}-${String(week).padStart(2, "0")}`,
    label: `wk ${week}`,
  };
}

type Tooltip = { x: number; y: number; lines: string[] } | null;

function useTooltip() {
  const [tooltip, setTooltip] = useState<Tooltip>(null);
  return { tooltip, setTooltip };
}

function TooltipBox({ tooltip }: { tooltip: Tooltip }) {
  if (!tooltip) return null;
  return (
    <div
      className={styles.tooltip}
      style={{ left: tooltip.x, top: tooltip.y }}
      role="status"
    >
      {tooltip.lines.map((line, index) => (
        <div key={index} className={index === 0 ? styles.tooltipTitle : undefined}>
          {line}
        </div>
      ))}
    </div>
  );
}

function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className={styles.legend}>
      {items.map((item) => (
        <span key={item.label} className={styles.legendItem}>
          <span className={styles.legendSwatch} style={{ background: item.color }} />
          {item.label}
        </span>
      ))}
    </div>
  );
}

function niceMax(value: number) {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((candidate) => candidate * power >= value / 4) ?? 10;
  return Math.ceil(value / (step * power)) * step * power;
}

/* ---------------- 1. Orderintake per week ---------------- */

export function OrderIntakeChart({
  orders,
  collectionByProduct,
}: {
  orders: SalesOrder[];
  collectionByProduct: Map<string, string>;
}) {
  const { tooltip, setTooltip } = useTooltip();

  const { weeks, collections, max } = useMemo(() => {
    const byWeek = new Map<string, { label: string; values: Map<string, number> }>();
    const totals = new Map<string, number>();

    for (const order of orders.filter(countedSales)) {
      if (!order.orderDate) continue;
      const week = weekKey(order.orderDate);
      const entry = byWeek.get(week.key) ?? { label: week.label, values: new Map() };
      byWeek.set(week.key, entry);
      for (const line of order.lines) {
        const collection = collectionByProduct.get(line.productId) || "Overig";
        const value = lineValue(line);
        entry.values.set(collection, (entry.values.get(collection) ?? 0) + value);
        totals.set(collection, (totals.get(collection) ?? 0) + value);
      }
    }

    // Grootste collecties krijgen een eigen kleur; de rest valt onder 'Overig'.
    const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
    const named = ranked.filter((name) => name !== "Overig").slice(0, 3);
    const hasOther = ranked.some((name) => !named.includes(name));
    const collections = [
      ...named.map((name, index) => ({ name, color: SERIES[index] })),
      ...(hasOther ? [{ name: "Overig", color: OTHER }] : []),
    ];

    const weeks = [...byWeek.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-12)
      .map(([key, entry]) => {
        const segments = collections.map((collection) => ({
          ...collection,
          value:
            collection.name === "Overig"
              ? [...entry.values.entries()]
                  .filter(([name]) => !named.includes(name))
                  .reduce((sum, [, value]) => sum + value, 0)
              : entry.values.get(collection.name) ?? 0,
        }));
        return {
          key,
          label: entry.label,
          segments,
          total: segments.reduce((sum, segment) => sum + segment.value, 0),
        };
      });

    return {
      weeks,
      collections,
      max: niceMax(Math.max(0, ...weeks.map((week) => week.total))),
    };
  }, [orders, collectionByProduct]);

  const width = 420;
  const height = 230;
  const left = 58;
  const bottom = 26;
  const plotHeight = height - bottom - 16;
  const slot = weeks.length ? (width - left) / weeks.length : 0;
  const barWidth = Math.min(34, slot * 0.6);

  return (
    <article className={`content-card ${styles.card}`}>
      <header className={styles.cardHeader}>
        <div>
          <h2 className="content-card-title">Orderintake per week</h2>
          <p className="content-card-description">
            Waarde van bevestigde verkooporders, excl. btw, per collectie.
          </p>
        </div>
        <Legend items={collections.map((item) => ({ label: item.name, color: item.color }))} />
      </header>

      {weeks.length === 0 ? (
        <div className={styles.empty}>Nog geen bevestigde orders.</div>
      ) : (
        <div className={styles.plot} onMouseLeave={() => setTooltip(null)}>
          <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Orderintake per week">
            {[0, 0.5, 1].map((fraction) => {
              const y = 16 + plotHeight * (1 - fraction);
              return (
                <g key={fraction}>
                  <line x1={left} x2={width} y1={y} y2={y} className={styles.grid} />
                  <text x={left - 8} y={y + 4} textAnchor="end" className={styles.axis}>
                    {money(max * fraction)}
                  </text>
                </g>
              );
            })}
            {weeks.map((week, index) => {
              const x = left + index * slot + (slot - barWidth) / 2;
              let offset = 0;
              return (
                <g key={week.key}>
                  {week.segments.map((segment) => {
                    if (segment.value <= 0) return null;
                    const h = (segment.value / max) * plotHeight;
                    const y = 16 + plotHeight - offset - h;
                    offset += h;
                    return (
                      <rect
                        key={segment.name}
                        x={x}
                        y={y + 1}
                        width={barWidth}
                        height={Math.max(h - 2, 1)}
                        rx={3}
                        fill={segment.color}
                      />
                    );
                  })}
                  <text x={x + barWidth / 2} y={height - 8} textAnchor="middle" className={styles.axis}>
                    {week.label}
                  </text>
                  {/* Groter klikvlak dan de staaf zelf, voor de tooltip. */}
                  <rect
                    x={left + index * slot}
                    y={16}
                    width={slot}
                    height={plotHeight}
                    fill="transparent"
                    onMouseMove={(event) => {
                      const box = (event.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                      setTooltip({
                        x: event.clientX - box.left + 12,
                        y: event.clientY - box.top - 10,
                        lines: [
                          `${week.label} · ${money(week.total)}`,
                          ...week.segments
                            .filter((segment) => segment.value > 0)
                            .map((segment) => `${segment.name}: ${money(segment.value)}`),
                        ],
                      });
                    }}
                  />
                </g>
              );
            })}
          </svg>
          <TooltipBox tooltip={tooltip} />
        </div>
      )}
    </article>
  );
}

/* ---------------- 2. Verkocht vs ingekocht per collectie ---------------- */

export function SoldVsPurchasedChart({
  orders,
  purchaseOrders,
  collectionByProduct,
}: {
  orders: SalesOrder[];
  purchaseOrders: PurchaseOrder[];
  collectionByProduct: Map<string, string>;
}) {
  const { tooltip, setTooltip } = useTooltip();

  const rows = useMemo(() => {
    const map = new Map<string, { sold: number; purchased: number }>();
    const get = (name: string) => {
      const entry = map.get(name) ?? { sold: 0, purchased: 0 };
      map.set(name, entry);
      return entry;
    };

    for (const order of orders.filter(countedSales)) {
      for (const line of order.lines) {
        get(collectionByProduct.get(line.productId) || "Overig").sold += line.quantity;
      }
    }

    for (const order of purchaseOrders) {
      if (order.status === "Geannuleerd") continue;
      for (const line of order.lines ?? []) {
        get(line.collectionCode || collectionByProduct.get(line.productId) || "Overig").purchased +=
          line.orderedQuantity;
      }
    }

    return [...map.entries()]
      .map(([name, value]) => ({ name, ...value }))
      .filter((row) => row.sold > 0 || row.purchased > 0)
      .sort((a, b) => b.purchased + b.sold - (a.purchased + a.sold))
      .slice(0, 6);
  }, [orders, purchaseOrders, collectionByProduct]);

  const max = niceMax(Math.max(0, ...rows.flatMap((row) => [row.sold, row.purchased])));
  const width = 420;
  const height = 230;
  const left = 44;
  const bottom = 26;
  const plotHeight = height - bottom - 22;
  const slot = rows.length ? (width - left) / rows.length : 0;
  const barWidth = Math.min(28, slot * 0.3);

  return (
    <article className={`content-card ${styles.card}`}>
      <header className={styles.cardHeader}>
        <div>
          <h2 className="content-card-title">Verkocht en ingekocht</h2>
          <p className="content-card-description">Stuks per collectie; het verschil is open-to-buy.</p>
        </div>
        <Legend
          items={[
            { label: "Verkocht", color: SERIES[0] },
            { label: "Ingekocht", color: SERIES[1] },
          ]}
        />
      </header>

      {rows.length === 0 ? (
        <div className={styles.empty}>Nog geen orders of inkoop.</div>
      ) : (
        <div className={styles.plot} onMouseLeave={() => setTooltip(null)}>
          <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Verkocht en ingekocht per collectie">
            {[0, 0.5, 1].map((fraction) => {
              const y = 22 + plotHeight * (1 - fraction);
              return (
                <g key={fraction}>
                  <line x1={left} x2={width} y1={y} y2={y} className={styles.grid} />
                  <text x={left - 8} y={y + 4} textAnchor="end" className={styles.axis}>
                    {number(max * fraction)}
                  </text>
                </g>
              );
            })}
            {rows.map((row, index) => {
              const center = left + index * slot + slot / 2;
              const bars = [
                { value: row.sold, color: SERIES[0], x: center - barWidth - 1 },
                { value: row.purchased, color: SERIES[1], x: center + 1 },
              ];
              const otb = row.purchased - row.sold;
              return (
                <g key={row.name}>
                  {bars.map((bar, barIndex) => {
                    const h = (bar.value / max) * plotHeight;
                    return (
                      <g key={barIndex}>
                        <rect x={bar.x} y={22 + plotHeight - h} width={barWidth} height={Math.max(h, 1)} rx={3} fill={bar.color} />
                        <text x={bar.x + barWidth / 2} y={22 + plotHeight - h - 5} textAnchor="middle" className={styles.value}>
                          {number(bar.value)}
                        </text>
                      </g>
                    );
                  })}
                  <text x={center} y={height - 8} textAnchor="middle" className={styles.axis}>
                    {row.name}
                  </text>
                  <rect
                    x={left + index * slot}
                    y={0}
                    width={slot}
                    height={height - bottom}
                    fill="transparent"
                    onMouseMove={(event) => {
                      const box = (event.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                      setTooltip({
                        x: event.clientX - box.left + 12,
                        y: event.clientY - box.top - 10,
                        lines: [
                          row.name,
                          `Verkocht: ${number(row.sold)} st.`,
                          `Ingekocht: ${number(row.purchased)} st.`,
                          `Open-to-buy: ${otb > 0 ? "+" : ""}${number(otb)} st.`,
                        ],
                      });
                    }}
                  />
                </g>
              );
            })}
          </svg>
          <TooltipBox tooltip={tooltip} />
        </div>
      )}
    </article>
  );
}

/* ---------------- 3. Top 10 artikelen ---------------- */

export function TopArticlesChart({ orders }: { orders: SalesOrder[] }) {
  const [measure, setMeasure] = useState<"quantity" | "value">("quantity");

  const rows = useMemo(() => {
    const map = new Map<string, { name: string; code: string; quantity: number; value: number }>();
    for (const order of orders.filter(countedSales)) {
      for (const line of order.lines) {
        const key = line.productId || line.productCode;
        // Het artikelnummer zonder kleurcode (SS271215-32 → SS271215).
        const code = String(line.productCode ?? "").split("-")[0];
        const entry = map.get(key) ?? { name: line.productName, code, quantity: 0, value: 0 };
        entry.quantity += line.quantity;
        entry.value += lineValue(line);
        map.set(key, entry);
      }
    }
    return [...map.values()].sort((a, b) => b[measure] - a[measure]).slice(0, 10);
  }, [orders, measure]);

  const max = Math.max(1, ...rows.map((row) => row[measure]));

  return (
    <article className={`content-card ${styles.card}`}>
      <header className={styles.cardHeader}>
        <div>
          <h2 className="content-card-title">Top 10 artikelen</h2>
          <p className="content-card-description">Best verkocht in bevestigde orders.</p>
        </div>
        <div className={styles.toggle} role="group" aria-label="Meeteenheid">
          <button type="button" className={measure === "quantity" ? styles.toggleActive : ""} onClick={() => setMeasure("quantity")}>
            Stuks
          </button>
          <button type="button" className={measure === "value" ? styles.toggleActive : ""} onClick={() => setMeasure("value")}>
            Omzet
          </button>
        </div>
      </header>

      {rows.length === 0 ? (
        <div className={styles.empty}>Nog geen bevestigde orders.</div>
      ) : (
        <ol className={styles.barList}>
          {rows.map((row) => (
            <li key={row.code + row.name} title={`${row.name} · ${number(row.quantity)} st. · ${money(row.value)}`}>
              <span className={styles.barLabel}>
                <strong>{row.name}</strong>
                <span>{row.code}</span>
              </span>
              <span className={styles.barTrack}>
                <span className={styles.barFill} style={{ width: `${(row[measure] / max) * 100}%` }} />
              </span>
              <span className={styles.barValue}>
                {measure === "quantity" ? `${number(row.quantity)} st.` : money(row.value)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}

/* ---------------- Te doen ---------------- */

type TodoRecord = { key: string; label: string; detail: string; href: string };
type TodoItem = {
  label: string;
  tone: "warning" | "info";
  records: TodoRecord[];
  moreHref: string;
};

const MAX_RECORDS = 3;

function orderRecord(order: SalesOrder, detail: string): TodoRecord {
  return {
    key: order.id,
    label: `${order.orderNumber} · ${order.customerName}`,
    detail,
    href: `/verkoop/${encodeURIComponent(order.id)}`,
  };
}

function shortDate(value?: string | null) {
  if (!value) return "";
  return new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short" }).format(
    new Date(`${value.slice(0, 10)}T12:00:00`),
  );
}

export function TodoCard({
  orders,
  purchaseOrders,
  products,
  deliveriesToInvoice,
}: {
  orders: SalesOrder[];
  purchaseOrders: PurchaseOrder[];
  products: Product[];
  deliveriesToInvoice: DeliveryToInvoice[];
}) {
  const items = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);

    const list: TodoItem[] = [
      {
        label: "Nieuwe orders uit de klantomgeving",
        tone: "warning",
        moreHref: "/verkoop",
        records: orders
          .filter(
            (order) =>
              order.source === "klantomgeving" &&
              !order.portalSeenAt &&
              order.status !== "Geannuleerd",
          )
          .map((order) =>
            orderRecord(
              order,
              `Geplaatst ${shortDate(order.submittedAt ?? order.createdAt)}${
                order.requestedDeliveryDate ? ` · levering ${shortDate(order.requestedDeliveryDate)}` : ""
              }; voorraad nog toewijzen`,
            ),
          ),
      },
      {
        label: "Agentorders bevestigen",
        tone: "warning",
        moreHref: "/verkoop?filter=te-bevestigen",
        records: orders
          .filter((order) => order.status === "Concept" && order.submittedAt)
          .map((order) => orderRecord(order, `Geplaatst ${shortDate(order.submittedAt)}`)),
      },
      {
        label: "Opnieuw bevestigen",
        tone: "warning",
        moreHref: "/verkoop",
        records: orders
          .filter(
            (order) =>
              order.changedAfterConfirmationAt &&
              order.status !== "Concept" &&
              order.status !== "Geannuleerd",
          )
          .map((order) =>
            orderRecord(order, `Gewijzigd ${shortDate(order.changedAfterConfirmationAt)}; stuur een nieuwe bevestiging`),
          ),
      },
      {
        label: "Conceptorders afronden",
        tone: "info",
        moreHref: "/verkoop",
        records: orders
          .filter((order) => order.status === "Concept" && !order.submittedAt)
          .map((order) => orderRecord(order, "Nog niet bevestigd")),
      },
      {
        label: "Inkooporders in concept",
        tone: "info",
        moreHref: "/inkoop",
        records: purchaseOrders
          .filter((order) => order.status === "Concept")
          .map((order) => ({
            key: order.id,
            label: `${order.orderNumber} · ${order.supplierName}`,
            detail: "Nog niet besteld bij de fabrikant",
            href: `/inkoop/${encodeURIComponent(order.id)}`,
          })),
      },
      {
        label: "Ontvangst te laat",
        tone: "warning",
        moreHref: "/inkoop",
        records: purchaseOrders
          .filter(
            (order) =>
              (order.status === "Besteld" || order.status === "Deels ontvangen") &&
              order.expectedDeliveryDate &&
              order.expectedDeliveryDate.slice(0, 10) < today,
          )
          .map((order) => ({
            key: order.id,
            label: `${order.orderNumber} · ${order.supplierName}`,
            detail: `Verwacht ${shortDate(order.expectedDeliveryDate)}`,
            href: `/inkoop/${encodeURIComponent(order.id)}`,
          })),
      },
      {
        label: "Factuur maken",
        tone: "warning",
        moreHref: "#te-factureren",
        records: deliveriesToInvoice.map((delivery) => ({
          key: delivery.id,
          label: `${delivery.deliveryNumber} · ${delivery.customerName}`,
          detail: `Verstuurd ${shortDate(delivery.deliveryDate)} · ${delivery.orderNumber}; nog geen factuur`,
          href: "#te-factureren",
        })),
      },
      {
        label: "Artikelen onvolledig",
        tone: "info",
        moreHref: "/artikelen",
        records: products
          .filter(
            (product) =>
              product.status !== "Inactief" &&
              (!(product.wholesalePrice > 0) || !product.supplierId),
          )
          .map((product) => {
            const missing = [
              !(product.wholesalePrice > 0) ? "geen verkoopprijs" : "",
              !product.supplierId ? "geen leverancier" : "",
            ].filter(Boolean);
            return {
              key: product.id,
              label: `${product.code} · ${product.name}`,
              detail: missing.join(" en ").replace(/^./, (letter) => letter.toUpperCase()),
              href: `/artikelen/${encodeURIComponent(product.id)}/bewerken`,
            };
          }),
      },
    ];

    return list.filter((item) => item.records.length > 0);
  }, [orders, purchaseOrders, products, deliveriesToInvoice]);

  return (
    <article className={`content-card ${styles.card}`}>
      <header className={styles.cardHeader}>
        <div>
          <h2 className="content-card-title">Te doen</h2>
          <p className="content-card-description">Klik op een onderwerp om te zien wat er openstaat.</p>
        </div>
      </header>
      {items.length === 0 ? (
        <div className={styles.done}>✓ Alles is bijgewerkt.</div>
      ) : (
        <div className={styles.todoGroups}>
          {items.map((item) => (
            <details key={item.label} className={styles.todoGroup}>
              <summary className={styles.todoGroupTitle}>
                <span className={`${styles.todoCount} ${item.tone === "warning" ? styles.todoWarning : styles.todoInfo}`}>
                  {item.records.length}
                </span>
                <span className={styles.todoGroupLabel}>{item.label}</span>
                <span className={styles.todoChevron} aria-hidden="true">›</span>
              </summary>
              <ul className={styles.todoList}>
                {item.records.slice(0, MAX_RECORDS).map((record) => (
                  <li key={record.key}>
                    <Link href={record.href} className={styles.todoLink}>
                      <span className={styles.todoText}>
                        <strong>{record.label}</strong>
                        <span>{record.detail}</span>
                      </span>
                      <span className={styles.todoArrow} aria-hidden="true">›</span>
                    </Link>
                  </li>
                ))}
              </ul>
              {item.records.length > MAX_RECORDS && (
                <Link href={item.moreHref} className={styles.todoMore}>
                  Nog {item.records.length - MAX_RECORDS} meer →
                </Link>
              )}
            </details>
          ))}
        </div>
      )}
    </article>
  );
}

/* ---------------- Recente verkooporders (compact) ---------------- */

export function RecentOrdersCard({
  orders,
  statusTone,
  totalOf,
}: {
  orders: SalesOrder[];
  statusTone: (status: SalesOrder["status"]) => string;
  totalOf: (order: SalesOrder) => number;
}) {
  return (
    <article className={`content-card ${styles.card}`}>
      <header className={styles.cardHeader}>
        <div>
          <h2 className="content-card-title">Recente verkooporders</h2>
          <p className="content-card-description">Laatst aangemaakt of gewijzigd.</p>
        </div>
        <Link href="/verkoop" className="text-button">
          Alle orders →
        </Link>
      </header>
      {orders.length === 0 ? (
        <div className={styles.empty}>Nog geen verkooporders.</div>
      ) : (
        <ul className={styles.orderList}>
          {orders.map((order) => {
            const submitted = order.status === "Concept" && order.submittedAt;
            return (
              <li key={order.id}>
                <Link href={`/verkoop/${encodeURIComponent(order.id)}`} className={styles.orderLink}>
                  <span className={styles.todoText}>
                    <strong>{order.customerName}</strong>
                    <span>{order.orderNumber}</span>
                  </span>
                  <span className={`status-badge status-${submitted ? "warning" : statusTone(order.status)}`}>
                    {submitted ? "Te bevestigen" : order.status}
                  </span>
                  <span className={styles.orderAmount}>{money(totalOf(order))}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </article>
  );
}

/** Artikel/kleur met veel inkoop en relatief weinig verkoop. */
export function slowMoverRows(orders: SalesOrder[], purchaseOrders: PurchaseOrder[], products: Product[]) {
    const productById = new Map(products.map((product) => [product.id, product]));
    const map = new Map<
      string,
      { productId: string; name: string; code: string; color: string; collection: string; purchased: number; sold: number }
    >();
    const get = (productId: string, color: string, fallbackName: string, fallbackCode: string) => {
      const key = `${productId}__${color.toLowerCase()}`;
      const product = productById.get(productId);
      const entry =
        map.get(key) ??
        {
          productId,
          name: product?.name || fallbackName,
          code: product?.code || String(fallbackCode).split("-")[0],
          color,
          collection: product?.collection ?? "",
          purchased: 0,
          sold: 0,
        };
      map.set(key, entry);
      return entry;
    };

    for (const order of purchaseOrders) {
      if (order.status === "Geannuleerd") continue;
      for (const line of order.lines ?? []) {
        get(line.productId, line.color, line.productName, line.productCode).purchased += line.orderedQuantity;
      }
    }
    for (const order of orders.filter(countedSales)) {
      for (const line of order.lines) {
        const key = `${line.productId}__${line.color.toLowerCase()}`;
        // Alleen kleuren die ook zijn ingekocht tellen mee.
        if (map.has(key)) map.get(key)!.sold += line.quantity;
      }
    }

    return [...map.values()]
      .filter((row) => row.purchased >= MIN_PURCHASED)
      .map((row) => ({ ...row, rate: row.sold / row.purchased, free: row.purchased - row.sold }))
      .filter((row) => row.rate < ATTENTION_BELOW)
      .sort((a, b) => a.rate - b.rate || b.free - a.free);
}

/** Varianten (artikel, kleur, maat) waarvan meer verkocht is dan ingekocht. */
export function shortVariantCount(orders: SalesOrder[], purchaseOrders: PurchaseOrder[]) {
  const balance = new Map<string, number>();
  for (const order of purchaseOrders) {
    if (order.status === "Geannuleerd") continue;
    for (const line of order.lines ?? []) {
      balance.set(line.variantId, (balance.get(line.variantId) ?? 0) + line.orderedQuantity);
    }
  }
  for (const order of orders.filter(countedSales)) {
    for (const line of order.lines) {
      balance.set(line.variantId, (balance.get(line.variantId) ?? 0) - line.quantity);
    }
  }
  return [...balance.values()].filter((value) => value < 0).length;
}

/* ---------------- Aandacht artikelen (slow movers) ---------------- */

const MIN_PURCHASED = 30;
const ATTENTION_BELOW = 0.6;
const CRITICAL_BELOW = 0.25;

export function SlowMoversCard({
  orders,
  purchaseOrders,
  products,
}: {
  orders: SalesOrder[];
  purchaseOrders: PurchaseOrder[];
  products: Product[];
}) {
  const [collection, setCollection] = useState("");

  const allRows = useMemo(() => slowMoverRows(orders, purchaseOrders, products), [orders, purchaseOrders, products]);

  const collections = useMemo(
    () => [...new Set(allRows.map((row) => row.collection).filter(Boolean))].sort(),
    [allRows],
  );
  const rows = allRows.filter((row) => !collection || row.collection === collection).slice(0, 8);

  return (
    <article className={`content-card ${styles.card}`}>
      <header className={styles.cardHeader}>
        <div>
          <h2 className="content-card-title">Aandacht artikelen</h2>
          <p className="content-card-description">
            Veel ingekocht, relatief weinig verkocht (minder dan 60% van de inkoop). Geef deze extra aandacht in de verkoop.
          </p>
        </div>
        <div className={styles.headerActions}>
          <select
            className={styles.select}
            value={collection}
            onChange={(event) => setCollection(event.target.value)}
            aria-label="Collectie"
          >
            <option value="">Alle collecties</option>
            {collections.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
          <Link href="/inkoop/otb" className="text-button">
            Open-to-buy →
          </Link>
        </div>
      </header>

      {rows.length === 0 ? (
        <div className={styles.done}>✓ Geen slow movers: alle ingekochte artikelen verkopen goed.</div>
      ) : (
        <div className="table-wrapper">
          <table className={`data-table ${styles.slowTable}`}>
            <thead>
              <tr>
                <th>Artikel</th>
                <th>Kleur</th>
                <th>Collectie</th>
                <th className="table-number">Ingekocht</th>
                <th className="table-number">Verkocht</th>
                <th>Verkoopgraad</th>
                <th className="table-number">Nog vrij</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const critical = row.rate < CRITICAL_BELOW;
                return (
                  <tr key={`${row.productId}-${row.color}`}>
                    <td>
                      <Link href={`/artikelen/${encodeURIComponent(row.productId)}`} className="table-link">
                        {row.name}
                      </Link>
                      <div className={styles.meta}>{row.code}</div>
                    </td>
                    <td>{row.color}</td>
                    <td>{row.collection}</td>
                    <td className="table-number">{number(row.purchased)}</td>
                    <td className="table-number">{number(row.sold)}</td>
                    <td>
                      <span className={styles.rate}>
                        <span className={styles.rateTrack}>
                          <span
                            className={styles.rateFill}
                            style={{ width: `${Math.round(row.rate * 100)}%`, background: critical ? "#c23b3b" : "#c98a2e" }}
                          />
                        </span>
                        {Math.round(row.rate * 100)}%
                      </span>
                    </td>
                    <td className="table-number table-primary">{number(row.free)}</td>
                    <td>
                      <span className={`status-badge status-${critical ? "danger" : "warning"}`}>
                        {critical ? "Kritiek" : "Aandacht"}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}

/* ---------------- Voorraadkaart met Laag / Hoog ---------------- */

export function StockMetric({ short, high }: { short: number; high: number }) {
  const [mode, setMode] = useState<"low" | "high">("low");
  const isLow = mode === "low";
  const value = isLow ? short : high;

  return (
    <article className={`metric-card ${styles.stockMetric}`}>
      <div className={styles.stockTop}>
        <div>
          <div className="metric-label">Voorraad</div>
          <div className="metric-value">{value}</div>
        </div>
        <div className={styles.toggle} role="group" aria-label="Voorraad laag of hoog">
          <button type="button" className={isLow ? styles.toggleActive : ""} onClick={() => setMode("low")}>
            Laag
          </button>
          <button type="button" className={!isLow ? styles.toggleActive : ""} onClick={() => setMode("high")}>
            Hoog
          </button>
        </div>
      </div>
      <Link href={isLow ? "/inkoop/otb?view=short" : "/inkoop/otb?view=free"} className={styles.stockLink}>
        <span className={`metric-change metric-${value > 0 ? "warning" : "positive"}`}>
          {isLow ? "Tekort" : "Slow movers"}
        </span>
        <span className="metric-detail">
          {isLow ? "varianten meer verkocht dan ingekocht" : "artikelkleuren veel ingekocht, weinig verkocht"}
        </span>
      </Link>
    </article>
  );
}

/* ---------------- Klaar om te factureren ---------------- */

type InvoiceCustomer = {
  id: string;
  customerNumber: string;
  companyName: string;
  invoiceEmail?: string;
  email?: string;
  country?: string;
  vatNumber?: string;
  paymentDays?: number;
};

const EU_COUNTRIES = new Set([
  "België", "Bulgarije", "Cyprus", "Denemarken", "Duitsland", "Estland", "Finland", "Frankrijk",
  "Griekenland", "Hongarije", "Ierland", "Italië", "Kroatië", "Letland", "Litouwen", "Luxemburg",
  "Malta", "Oostenrijk", "Polen", "Portugal", "Roemenië", "Slovenië", "Slowakije", "Spanje",
  "Tsjechië", "Zweden",
]);

function vatRegime(customer?: InvoiceCustomer) {
  const country = customer?.country || "Nederland";
  if (country === "Nederland") return "NL 21%";
  if (EU_COUNTRIES.has(country)) return customer?.vatNumber ? "EU 0% (ICP)" : "EU — btw-nummer ontbreekt";
  return "Buiten EU 0%";
}

export function ReadyToInvoiceCard({
  deliveries,
  customers,
  onCreateInvoice,
}: {
  deliveries: DeliveryToInvoice[];
  customers: InvoiceCustomer[];
  onCreateInvoice: (deliveryId: string) => Promise<void>;
}) {
  const [busyId, setBusyId] = useState("");
  const [createError, setCreateError] = useState("");
  const customerById = useMemo(() => new Map(customers.map((customer) => [customer.id, customer])), [customers]);

  const rows = useMemo(
    () =>
      deliveries.map((delivery) => {
        const customer = customerById.get(delivery.customerId);
        return { delivery, customer, regime: vatRegime(customer) };
      }),
    [deliveries, customerById],
  );

  async function exportExcel() {
    const XLSX = await import("xlsx");
    const overview = rows.map(({ delivery, customer, regime }) => ({
      Pakbon: delivery.deliveryNumber,
      Verzenddatum: delivery.deliveryDate,
      Ordernummer: delivery.orderNumber,
      Klantnummer: customer?.customerNumber || delivery.customerNumber,
      Klant: delivery.customerName,
      "Factuur e-mail": delivery.invoiceEmail || customer?.invoiceEmail || customer?.email || "",
      Land: customer?.country || "",
      "Btw-nummer": customer?.vatNumber || "",
      "Btw-soort": regime,
      Betaaltermijn: `${delivery.paymentDays || customer?.paymentDays || 30} dagen`,
      Stuks: delivery.quantity,
      "Subtotaal excl. btw": Math.round(delivery.subtotal * 100) / 100,
      "Orderkorting %": delivery.orderDiscountPercentage || 0,
    }));
    const lines = rows.flatMap(({ delivery }) =>
      delivery.lines.map((line) => ({
        Pakbon: delivery.deliveryNumber,
        Ordernummer: delivery.orderNumber,
        Klant: delivery.customerName,
        Artikelnummer: line.productCode,
        Omschrijving: line.productName,
        Kleur: line.color,
        Maat: line.size,
        SKU: line.sku,
        Aantal: line.quantity,
        "Prijs per stuk": line.unitPrice,
        "Korting %": line.discountPercentage || 0,
        "Regeltotaal excl. btw": Math.round(line.total * 100) / 100,
      })),
    );
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(overview), "Te factureren");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(lines), "Regels");
    XLSX.writeFile(workbook, `te-factureren-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  return (
    <article id="te-factureren" className={`content-card ${styles.card}`}>
      <header className={styles.cardHeader}>
        <div>
          <h2 className="content-card-title">Klaar om te factureren</h2>
          <p className="content-card-description">
            Per verzending (pakbon) een factuur maken en versturen. Boek hem daarna in Exact.
          </p>
        </div>
        {rows.length > 0 && (
          <button type="button" className="button button-secondary" onClick={() => void exportExcel()}>
            Exporteren naar Excel
          </button>
        )}
      </header>

      {createError && <div className={styles.createError}>{createError}</div>}

      {rows.length === 0 ? (
        <div className={styles.done}>✓ Niets te factureren: voor elke verzending is een factuur gemaakt.</div>
      ) : (
        <div className="table-wrapper">
          <table className={`data-table ${styles.slowTable}`}>
            <thead>
              <tr>
                <th>Pakbon</th>
                <th>Order</th>
                <th>Klant</th>
                <th>Btw-soort</th>
                <th>Factuur e-mail</th>
                <th>Betaaltermijn</th>
                <th className="table-number">Stuks</th>
                <th className="table-number">Excl. btw</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map(({ delivery, customer, regime }) => (
                <tr key={delivery.id}>
                  <td>
                    <div className="table-primary">{delivery.deliveryNumber}</div>
                    <div className={styles.meta}>Verstuurd {shortDate(delivery.deliveryDate)}</div>
                  </td>
                  <td>
                    <Link href={`/verkoop/${encodeURIComponent(delivery.orderId)}`} className="table-link">
                      {delivery.orderNumber}
                    </Link>
                  </td>
                  <td>
                    <div className="table-primary">{delivery.customerName}</div>
                    <div className={styles.meta}>
                      {customer?.customerNumber || delivery.customerNumber}
                      {customer?.vatNumber ? ` · ${customer.vatNumber}` : ""}
                    </div>
                  </td>
                  <td>{regime}</td>
                  <td>{delivery.invoiceEmail || customer?.invoiceEmail || customer?.email || "—"}</td>
                  <td>{delivery.paymentDays || customer?.paymentDays || 30} dagen</td>
                  <td className="table-number">{number(delivery.quantity)}</td>
                  <td className="table-number table-primary">{money(delivery.subtotal)}</td>
                  <td className="table-number">
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={busyId === delivery.id}
                      onClick={async () => {
                        setBusyId(delivery.id);
                        setCreateError("");
                        try {
                          await onCreateInvoice(delivery.id);
                        } catch (error) {
                          setCreateError(
                            error instanceof Error ? error.message : "Factuur maken mislukt.",
                          );
                        } finally {
                          setBusyId("");
                        }
                      }}
                    >
                      Factuur maken
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}

