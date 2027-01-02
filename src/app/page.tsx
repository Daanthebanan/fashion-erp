"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useState,
} from "react";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  getInvoiceOutstandingAmount,
  getInvoices,
  type Invoice,
} from "@/lib/invoices";
import {
  type InventoryVariantRow,
} from "@/lib/inventory";
import {
  fetchPurchaseOrders,
  type PurchaseOrder,
} from "@/lib/purchasing";
import {
  getSalesOrders,
  loadSalesOrders,
  loadDeliveriesToInvoice,
  createInvoiceForDelivery,
  type DeliveryToInvoice,
  getSalesOrderTotals,
  type SalesOrder,
} from "@/lib/sales";
import { useAccess } from "@/lib/access-client";
import { canEdit, canView, mayOpenPage, type RightArea } from "@/lib/auth/rights";
import styles from "./dashboard.module.css";
import insightStyles from "@/components/dashboard/dashboard-insights.module.css";
import {
  OrderIntakeChart,
  ReadyToInvoiceCard,
  RecentOrdersCard,
  SlowMoversCard,
  StockMetric,
  shortVariantCount,
  slowMoverRows,
  SoldVsPurchasedChart,
  TodoCard,
  TopArticlesChart,
} from "@/components/dashboard/dashboard-insights";
import { getStoredProducts } from "@/lib/articles";
import { getCustomers as getCachedCustomers } from "@/lib/master-data";
import {
  AppIcon,
  type AppIconName,
} from "@/components/ui/app-icon";

type CustomerRevenue = {
  customerId: string;
  customerNumber: string;
  customerName: string;
  revenue: number;
  invoiceCount: number;
};

function money(value: number) {
  return new Intl.NumberFormat("nl-NL", {
    style: "currency",
    currency: "EUR",
  }).format(value);
}

function parseDashboardDate(
  value?: string | null,
) {
  if (!value) {
    return null;
  }

  const normalized = value.includes("T")
    ? value
    : `${value}T12:00:00`;

  const parsed = new Date(normalized);

  return Number.isFinite(parsed.getTime())
    ? parsed
    : null;
}

function date(value?: string | null) {
  const parsed = parseDashboardDate(value);

  if (!parsed) {
    return "—";
  }

  return new Intl.DateTimeFormat("nl-NL", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(parsed);
}

function day(value?: string | null) {
  const parsed = parseDashboardDate(value);

  return parsed
    ? String(parsed.getDate())
    : "—";
}

function month(value?: string | null) {
  const parsed = parseDashboardDate(value);

  if (!parsed) {
    return "";
  }

  return new Intl.DateTimeFormat("nl-NL", {
    month: "short",
  }).format(parsed);
}

function orderTone(status: string) {
  if (
    status === "Verzonden" ||
    status === "Gereed"
  ) {
    return "success" as const;
  }

  if (
    status === "Geannuleerd" ||
    status === "Aandacht"
  ) {
    return "danger" as const;
  }

  if (
    status === "Concept" ||
    status === "In behandeling"
  ) {
    return "warning" as const;
  }

  return "info" as const;
}

function isBookedInvoice(invoice: Invoice) {
  return ![
    "Concept",
    "Gecrediteerd",
  ].includes(invoice.status);
}

export default function DashboardPage() {
  const router = useRouter();
  const [salesOrders, setSalesOrders] = useState<
    SalesOrder[]
  >([]);
  const [purchaseOrders, setPurchaseOrders] =
    useState<PurchaseOrder[]>([]);
  const [invoices, setInvoices] = useState<
    Invoice[]
  >([]);
  const [inventoryRows, setInventoryRows] = useState<
    InventoryVariantRow[]
  >([]);
  const [loaded, setLoaded] = useState(false);
  const access = useAccess();
  const sees = (...areas: RightArea[]) => !access || canView(access.rights, areas);
  const opens = (href: string) => !access || mayOpenPage(access.rights, href);
  const [deliveriesToInvoice, setDeliveriesToInvoice] = useState<DeliveryToInvoice[]>([]);
  const products = getStoredProducts();
  const collectionByProduct = useMemo(
    () => new Map(products.map((product) => [product.id, product.collection])),
    [products],
  );
  const stockSignals = useMemo(
    () => ({
      short: shortVariantCount(salesOrders, purchaseOrders),
      high: slowMoverRows(salesOrders, purchaseOrders, products).length,
    }),
    [salesOrders, purchaseOrders, products],
  );

  useEffect(() => {
    // Verzendingen (pakbonnen) waarvoor nog geen factuur is gemaakt.
    loadDeliveriesToInvoice()
      .then(setDeliveriesToInvoice)
      .catch(() => setDeliveriesToInvoice([]));
  }, []);

  useEffect(() => {
    async function loadDashboardData() {
      const [orders, loadedPurchaseOrders] = await Promise.all([
        loadSalesOrders().catch(() => [] as SalesOrder[]),
        // Echte inkooporders uit de database (niet de oude lokale opslag).
        fetchPurchaseOrders().catch(() => [] as PurchaseOrder[]),
      ]);

      setSalesOrders(orders);
      setPurchaseOrders(loadedPurchaseOrders);
      setInvoices(getInvoices());
      setLoaded(true);

      fetch("/api/inventory")
        .then((response) => response.json())
        .then((inventory) => {
          setInventoryRows(
            Array.isArray(inventory)
              ? inventory
              : [],
          );
        })
        .catch(() => {
          setInventoryRows([]);
        });
    }

    void loadDashboardData();
  }, []);

  const dashboard = useMemo(() => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();

    const bookedInvoices =
      invoices.filter(isBookedInvoice);

    const revenueThisMonth =
      bookedInvoices
        .filter((invoice) => {
          const invoiceDate = new Date(
            `${invoice.invoiceDate}T12:00:00`,
          );

          return (
            invoiceDate.getFullYear() ===
              currentYear &&
            invoiceDate.getMonth() ===
              currentMonth
          );
        })
        .reduce(
          (total, invoice) =>
            total + invoice.subtotal,
          0,
        );

    const openInvoices = invoices.filter(
      (invoice) =>
        getInvoiceOutstandingAmount(invoice) >
        0,
    );

    const openInvoiceAmount =
      openInvoices.reduce(
        (total, invoice) =>
          total +
          getInvoiceOutstandingAmount(invoice),
        0,
      );

    const overdueInvoices =
      openInvoices.filter(
        (invoice) =>
          invoice.dueDate <
            now.toISOString().slice(0, 10) &&
          invoice.status !== "Betaald",
      );

    const openSalesOrders =
      salesOrders.filter(
        (order) =>
          ![
            "Verzonden",
            "Geannuleerd",
          ].includes(order.status),
      );

    const lowStockVariants =
      inventoryRows.filter(
        (variant) =>
          variant.physicalStock <=
          ((variant as any).minimumStock ?? 0),
      ).length;

    const ytdInvoices =
      bookedInvoices.filter((invoice) => {
        const invoiceDate = new Date(
          `${invoice.invoiceDate}T12:00:00`,
        );

        return (
          invoiceDate.getFullYear() ===
          currentYear
        );
      });

    const revenueByCustomer = new Map<
      string,
      CustomerRevenue
    >();

    ytdInvoices.forEach((invoice) => {
      const key =
        invoice.customerId ||
        invoice.customerNumber ||
        invoice.customerName;

      const current =
        revenueByCustomer.get(key) || {
          customerId: invoice.customerId,
          customerNumber:
            invoice.customerNumber,
          customerName:
            invoice.customerName,
          revenue: 0,
          invoiceCount: 0,
        };

      current.revenue += invoice.subtotal;
      current.invoiceCount += 1;
      revenueByCustomer.set(key, current);
    });

    const topCustomers = [
      ...revenueByCustomer.values(),
    ]
      .sort(
        (first, second) =>
          second.revenue - first.revenue,
      )
      .slice(0, 10);

    return {
      revenueThisMonth,
      openInvoiceAmount,
      openInvoiceCount:
        openInvoices.length,
      overdueInvoiceCount:
        overdueInvoices.length,
      openSalesOrderCount:
        openSalesOrders.length,
      lowStockVariants,
      topCustomers,
    };
  }, [invoices, salesOrders, inventoryRows]);

  const recentSalesOrders = useMemo(
    () =>
      [...salesOrders]
        .sort((first, second) =>
          second.updatedAt.localeCompare(
            first.updatedAt,
          ),
        )
        .slice(0, 5),
    [salesOrders],
  );

  const incomingPurchases = useMemo(
    () =>
      purchaseOrders
        .filter(
          // Alleen bestelde orders worden verwacht; concepten nog niet.
          (order) =>
            order.status === "Besteld" ||
            order.status === "Deels ontvangen",
        )
        .sort((first, second) => {
          const firstDate =
            parseDashboardDate(
              first.expectedDeliveryDate,
            )?.getTime() ??
            Number.MAX_SAFE_INTEGER;
          const secondDate =
            parseDashboardDate(
              second.expectedDeliveryDate,
            )?.getTime() ??
            Number.MAX_SAFE_INTEGER;

          return firstDate - secondDate;
        })
        .slice(0, 4),
    [purchaseOrders],
  );

  if (!loaded) {
    return null;
  }

  // Orderintake: bevestigde orders (niet concept of geannuleerd), excl. btw.
  const monthKey = new Date().toISOString().slice(0, 7);
  const countedOrders = salesOrders.filter(
    (order) => order.status !== "Concept" && order.status !== "Geannuleerd",
  );
  const intakeThisMonth = countedOrders
    .filter((order) => order.orderDate?.slice(0, 7) === monthKey)
    .reduce((total, order) => total + getSalesOrderTotals(order).subtotal, 0);

  // Ophea factureert per verzending vanuit Stitch en boekt daarna handmatig in Exact.
  const toInvoice = deliveriesToInvoice;
  const toInvoiceValue = toInvoice.reduce(
    (total, delivery) => total + delivery.subtotal,
    0,
  );

  const metrics = [
    sees("sales") && {
      label: "Orderintake deze maand",
      value: money(intakeThisMonth),
      change: opens("/rapportages") ? "Rapportage" : "Bekijk orders",
      detail: "bevestigde orders excl. btw",
      href: opens("/rapportages") ? "/rapportages" : "/verkoop",
      tone: "positive",
      icon: "trend" as AppIconName,
    },
    sees("finance") && {
      label: "Te factureren",
      value: money(toInvoiceValue),
      change: `${toInvoice.length} ${toInvoice.length === 1 ? "verzending" : "verzendingen"}`,
      detail: "verstuurd, nog geen factuur",
      href: "#te-factureren",
      tone: toInvoice.length > 0 ? "warning" : "neutral",
      icon: "wallet" as AppIconName,
    },
    sees("sales") && {
      label: "Open verkooporders",
      value: String(
        dashboard.openSalesOrderCount,
      ),
      change: "Bekijk orders",
      detail: "nog niet verzonden",
      href: "/verkoop",
      tone: "positive",
      icon: "clipboard" as AppIconName,
    },
  ].filter((metric) => metric !== false);

  return (
    <div>
      <PageHeader
        eyebrow="Overzicht"
        title="Dashboard"
        description="De belangrijkste actuele informatie uit STiTch ERP."
        action={
          <div className="button-group">
            {opens("/rapportages") && <Link
              href="/rapportages"
              className="button button-secondary"
            >
              Rapport bekijken
            </Link>}

            {opens("/verkoop/nieuw") && <Link
              href="/verkoop/nieuw"
              className="button button-primary"
            >
              <span className="button-plus">
                +
              </span>
              Nieuwe verkooporder
            </Link>}
          </div>
        }
      />

      <section className="metric-grid">
        {metrics.map((metric) => (
          <Link
            key={metric.label}
            href={metric.href}
            className={`${styles.metricLink} metric-card`}
          >
            <div className={styles.metricTop}>
              <div>
                <div className="metric-label">
                  {metric.label}
                </div>
                <div className="metric-value">
                  {metric.value}
                </div>
              </div>

              <div className={styles.metricIcon}>
                <AppIcon
                  name={metric.icon}
                  size={24}
                />
              </div>
            </div>

            <div className="metric-footer">
              <span
                className={`metric-change metric-${metric.tone}`}
              >
                {metric.change}
              </span>
              <span className="metric-detail">
                {metric.detail}
              </span>
            </div>
          </Link>
        ))}
        {sees("inventory", "purchasing") && sees("sales", "purchasing", "inventory") && <StockMetric
          short={stockSignals.short}
          high={stockSignals.high}
        />}
      </section>

      {/* Rij 1: wat er te doen is, orderintake en de laatste orders. */}
      <section className={insightStyles.rowThree}>
        <TodoCard
          orders={salesOrders}
          purchaseOrders={purchaseOrders}
          products={products}
          deliveriesToInvoice={sees("finance") ? deliveriesToInvoice : []}
        />
        {sees("sales") && <OrderIntakeChart orders={salesOrders} collectionByProduct={collectionByProduct} />}
        {sees("sales") && <RecentOrdersCard
          orders={recentSalesOrders}
          statusTone={(status) => orderTone(status)}
          totalOf={(order) => getSalesOrderTotals(order).total}
        />}
      </section>

      {/* Rij 2: drie even hoge blokken. */}
      <section className={insightStyles.rowThree}>
        {sees("sales", "purchasing") && <SoldVsPurchasedChart
          orders={salesOrders}
          purchaseOrders={purchaseOrders}
          collectionByProduct={collectionByProduct}
        />}
        {sees("sales") && <TopArticlesChart orders={salesOrders} />}
          {sees("purchasing") && <article className={`content-card ${insightStyles.card}`}>
            <div className="content-card-header">
              <div>
                <h2 className="content-card-title">
                  Verwachte leveringen
                </h2>
                <p className="content-card-description">
                  Eerstvolgende open
                  inkooporders.
                </p>
              </div>

              <Link
                href="/inkoop"
                className="text-button"
              >
                Alle inkooporders →
              </Link>
            </div>

            <div className="delivery-list">
              {incomingPurchases.map(
                (order) => {
                  const quantity =
                    order.lines.reduce(
                      (total, line) =>
                        total +
                        Math.max(
                          0,
                          line.orderedQuantity -
                            line.receivedQuantity,
                        ),
                      0,
                    );

                  return (
                    <Link
                      key={order.id}
                      href={`/inkoop/${order.id}`}
                      className={`delivery-item ${styles.deliveryLink}`}
                    >
                      <div className="delivery-date">
                        <span>
                          {day(
                            order.expectedDeliveryDate,
                          )}
                        </span>
                        <small>
                          {month(
                            order.expectedDeliveryDate,
                          )}
                        </small>
                      </div>

                      <div className="delivery-content">
                        <strong>
                          {order.supplierName}
                        </strong>
                        <span>
                          {order.orderNumber} ·{" "}
                          {quantity} stuks
                        </span>
                      </div>

                      <span className="delivery-arrow">
                        ›
                      </span>
                    </Link>
                  );
                },
              )}
            </div>

            {incomingPurchases.length ===
              0 && (
              <div className={styles.empty}>
                Geen open inkooporders.
              </div>
            )}

          </article>}

      </section>

      {/* Klaar om te factureren: per verzending een factuur maken. */}
      {(!access || canEdit(access.rights, ["finance"])) && <section className={insightStyles.rowFull}>
        <ReadyToInvoiceCard
          deliveries={deliveriesToInvoice}
          customers={getCachedCustomers()}
          onCreateInvoice={async (deliveryId) => {
            const invoice = await createInvoiceForDelivery(deliveryId);
            router.push(`/facturen/${invoice.id}`);
          }}
        />
      </section>}

      {/* Rij 3: slow movers over de volle breedte. */}
      {sees("inventory", "purchasing") && <section className={insightStyles.rowFull}>
        <SlowMoversCard
          orders={salesOrders}
          purchaseOrders={purchaseOrders}
          products={products}
        />
      </section>}

    </div>
  );
}
