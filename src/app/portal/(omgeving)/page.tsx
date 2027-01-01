import Link from "next/link";
import {
  loadPortalInvoices,
  loadPortalOrders,
  loadPortalProfile,
  requirePortalCustomer,
} from "@/lib/portal/server";
import { formatDate, formatMoney, orderStatusLabel } from "@/lib/portal/i18n";
import { OrderProgress } from "./order-progress";
import { getShopifyHomepageImage } from "@/lib/shopify/homepage-image";
import styles from "../portal-app.module.css";

export default async function PortalHomePage() {
  const context = await requirePortalCustomer();
  const { t, language } = context;
  const [profile, orders, invoices, backgroundEnabled] = await Promise.all([
    loadPortalProfile(context),
    loadPortalOrders(context),
    loadPortalInvoices(context),
    context.supabase
      .rpc("portal_background_enabled", { p_organization_id: context.active.organizationId })
      .then(({ data }) => data === true, () => false),
  ]);
  const background = backgroundEnabled ? await getShopifyHomepageImage() : null;

  const openOrders = orders.filter((order) =>
    ["Bevestigd", "Gereserveerd", "Gereed"].includes(order.status),
  );

  // Tijdbalk: lopende orders en orders die de laatste 14 dagen zijn verzonden.
  const recentDate = new Date();
  recentDate.setDate(recentDate.getDate() - 14);
  const recent = recentDate.toISOString().slice(0, 10);
  const tracked = orders
    .filter(
      (order) =>
        ["Bevestigd", "Gereserveerd", "Gereed"].includes(order.status) ||
        (order.status === "Verzonden" &&
          (order.deliveries[0]?.deliveryDate ?? order.orderDate) >= recent),
    )
    .slice(0, 6);

  // Cijfers voor de tegels bovenaan.
  const today = new Date().toISOString().slice(0, 10);
  const outstanding = invoices.reduce(
    (sum, invoice) => sum + Math.max(0, Number(invoice.outstandingAmount) || 0),
    0,
  );
  const overdue = invoices
    .filter((invoice) => invoice.dueDate && invoice.dueDate < today)
    .reduce((sum, invoice) => sum + Math.max(0, Number(invoice.outstandingAmount) || 0), 0);
  const counted = orders.filter((order) => order.status !== "Geannuleerd");
  const purchasedValue = counted.reduce((sum, order) => sum + (Number(order.subtotal) || 0), 0);
  const purchasedPieces = counted.reduce(
    (sum, order) => sum + order.lines.reduce((lines, line) => lines + (Number(line.quantity) || 0), 0),
    0,
  );

  return (
    <>
      <section
        className={background ? styles.hero : undefined}
        style={background ? { backgroundImage: `url(${JSON.stringify(background)})` } : undefined}
      >
        <div className={background ? styles.heroText : undefined}>
          <h1 className={styles.pageTitle}>
            {t("welcome")}, {profile.customer.contactPerson || profile.customer.companyName}
          </h1>
          <p className={styles.pageIntro}>{t("homeIntro")}</p>
        </div>
      </section>

      <div className={styles.stats}>
        <div className={styles.stat}>
          <div className={styles.statLabel}>{t("outstandingAmount")}</div>
          <div className={styles.statValue}>{formatMoney(outstanding, language)}</div>
          <div className={styles.muted}>
            {outstanding <= 0
              ? t("nothingOutstanding")
              : overdue > 0
                ? t("overdueAmount", { amount: formatMoney(overdue, language) })
                : `${t("paymentTerm")}: ${profile.customer.paymentDays} ${t("days")}`}
          </div>
        </div>
        <div className={styles.stat}>
          <div className={styles.statLabel}>{t("purchasedValue")}</div>
          <div className={styles.statValue}>{formatMoney(purchasedValue, language)}</div>
          <div className={styles.muted}>{t("purchasedNote")}</div>
        </div>
        <div className={styles.stat}>
          <div className={styles.statLabel}>{t("purchasedPieces")}</div>
          <div className={styles.statValue}>
            {purchasedPieces.toLocaleString(language === "en" ? "en-GB" : "nl-NL")}
          </div>
        </div>
        <div className={styles.stat}>
          <div className={styles.statLabel}>{t("openOrders")}</div>
          <div className={styles.statValue}>{openOrders.length}</div>
        </div>
      </div>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("orderProgress")}</h2>
        {tracked.length === 0 ? (
          <p className={styles.muted}>{t("noActiveOrders")}</p>
        ) : (
          <div className={styles.progressList}>
            {tracked.map((order) => (
              <OrderProgress
                key={order.id}
                order={order}
                t={t}
                language={language}
                companyName={profile.organization.name}
              />
            ))}
          </div>
        )}
      </section>

      <p style={{ marginBottom: 24 }}>
        <Link className={styles.primaryLink} href="/portal/collectie">
          {t("toCollection")}
        </Link>
      </p>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("lastOrders")}</h2>
        {orders.length === 0 ? (
          <p className={styles.muted}>{t("noOrders")}</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>{t("orderNumber")}</th>
                  <th>{t("orderDate")}</th>
                  <th>{t("status")}</th>
                  <th className={styles.number}>{t("total")}</th>
                </tr>
              </thead>
              <tbody>
                {orders.slice(0, 5).map((order) => (
                  <tr key={order.id}>
                    <td>
                      <Link className={styles.tableLink} href={`/portal/geschiedenis/order/${order.id}`}>
                        {order.orderNumber}
                      </Link>
                    </td>
                    <td>{formatDate(order.orderDate, language)}</td>
                    <td>{orderStatusLabel(order.status, t)}</td>
                    <td className={styles.number}>{formatMoney(order.total, language)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
