import Link from "next/link";
import {
  loadPortalInvoices,
  loadPortalOrders,
  requirePortalCustomer,
} from "@/lib/portal/server";
import { formatDate, formatMoney, orderStatusLabel } from "@/lib/portal/i18n";
import styles from "../../portal-app.module.css";

export default async function PortalHistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const params = await searchParams;
  const tab = params.tab === "facturen" ? "facturen" : "orders";
  const context = await requirePortalCustomer();
  const { t, language } = context;
  const [orders, invoices] = await Promise.all([
    loadPortalOrders(context),
    loadPortalInvoices(context),
  ]);
  const today = new Date().toISOString().slice(0, 10);

  return (
    <>
      <h1 className={styles.pageTitle}>{t("navHistory")}</h1>

      <nav className={styles.tabs}>
        <Link
          className={`${styles.tab} ${tab === "orders" ? styles.tabActive : ""}`}
          href="/portal/geschiedenis"
        >
          {t("orders")} ({orders.length})
        </Link>
        <Link
          className={`${styles.tab} ${tab === "facturen" ? styles.tabActive : ""}`}
          href="/portal/geschiedenis?tab=facturen"
        >
          {t("invoices")} ({invoices.length})
        </Link>
      </nav>

      <section className={styles.card}>
        {tab === "orders" ? (
          orders.length === 0 ? (
            <p className={styles.muted}>{t("noOrders")}</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>{t("orderNumber")}</th>
                    <th>{t("orderDate")}</th>
                    <th>{t("deliveryDate")}</th>
                    <th>{t("status")}</th>
                    <th className={styles.number}>{t("quantity")}</th>
                    <th className={styles.number}>{t("delivered")}</th>
                    <th className={styles.number}>{t("total")}</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((order) => {
                    const quantity = order.lines.reduce((sum, line) => sum + Number(line.quantity), 0);
                    const delivered = order.lines.reduce(
                      (sum, line) => sum + Number(line.deliveredQuantity),
                      0,
                    );
                    return (
                      <tr key={order.id}>
                        <td>
                          <Link
                            className={styles.tableLink}
                            href={`/portal/geschiedenis/order/${order.id}`}
                          >
                            {order.orderNumber}
                          </Link>
                        </td>
                        <td>{formatDate(order.orderDate, language)}</td>
                        <td>{formatDate(order.requestedDeliveryDate, language)}</td>
                        <td>{orderStatusLabel(order.status, t)}</td>
                        <td className={styles.number}>{quantity}</td>
                        <td className={styles.number}>{delivered}</td>
                        <td className={styles.number}>{formatMoney(order.total, language)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : invoices.length === 0 ? (
          <p className={styles.muted}>{t("noInvoices")}</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>{t("invoiceNumber")}</th>
                  <th>{t("invoiceDate")}</th>
                  <th>{t("dueDate")}</th>
                  <th>{t("orderNumber")}</th>
                  <th>{t("status")}</th>
                  <th className={styles.number}>{t("total")}</th>
                  <th className={styles.number}>{t("outstanding")}</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((invoice) => {
                  const isCredit = Number(invoice.total) < 0;
                  const outstanding = Number(invoice.outstandingAmount) || 0;
                  const overdue = outstanding > 0 && invoice.dueDate && invoice.dueDate < today;
                  const tone = isCredit
                    ? styles.dotInfo
                    : outstanding <= 0
                      ? styles.dotSuccess
                      : overdue
                        ? styles.dotDanger
                        : styles.dotWarning;
                  const label = isCredit
                    ? t("credit")
                    : outstanding <= 0
                      ? t("paid")
                      : overdue
                        ? t("overdue")
                        : t("open");
                  return (
                    <tr key={invoice.id}>
                      <td>{invoice.invoiceNumber}</td>
                      <td>{formatDate(invoice.invoiceDate, language)}</td>
                      <td>{formatDate(invoice.dueDate, language)}</td>
                      <td>{invoice.orderNumber ?? "—"}</td>
                      <td>
                        <span className={styles.status}>
                          <span className={`${styles.dot} ${tone}`} />
                          {label}
                        </span>
                      </td>
                      <td className={styles.number}>{formatMoney(invoice.total, language)}</td>
                      <td className={styles.number}>{formatMoney(outstanding, language)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
