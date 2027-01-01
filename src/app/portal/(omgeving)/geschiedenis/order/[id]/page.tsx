import Link from "next/link";
import { notFound } from "next/navigation";
import {
  colorKey,
  loadPortalCatalog,
  loadPortalColorImages,
  loadPortalOrders,
  loadPortalProfile,
  requirePortalCustomer,
} from "@/lib/portal/server";
import { formatDate, formatMoney, orderStatusLabel } from "@/lib/portal/i18n";
import { OrderProgress } from "../../../order-progress";
import styles from "../../../../portal-app.module.css";
import cart from "../../../winkelmand/cart.module.css";

type Line = Awaited<ReturnType<typeof loadPortalOrders>>[number]["lines"][number];

export default async function PortalOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ geplaatst?: string }>;
}) {
  const { id } = await params;
  const { geplaatst } = await searchParams;
  const context = await requirePortalCustomer();
  const { t, language } = context;
  const [orders, profile, colorImages] = await Promise.all([
    loadPortalOrders(context),
    loadPortalProfile(context),
    loadPortalColorImages(context),
  ]);

  const order = orders.find((item) => item.id === id);
  if (!order) notFound();
  const isOpen = ["Bevestigd", "Gereserveerd"].includes(order.status);

  // Net als in de winkelmand: één blok per artikel en kleur, maten naast elkaar.
  const catalog = await loadPortalCatalog(context, profile);
  const articleByCode = new Map(catalog.map((article) => [article.code, article]));
  const blocks = new Map<string, { code: string; name: string; color: string; lines: Line[] }>();
  for (const line of order.lines) {
    const key = `${line.productCode}|${line.color}`;
    const block = blocks.get(key) ?? { code: line.productCode, name: line.productName, color: line.color, lines: [] };
    block.lines.push(line);
    blocks.set(key, block);
  }
  const money = (value: number) => formatMoney(value, language);

  return (
    <>
      <p style={{ margin: "0 0 12px" }}>
        <Link className={styles.tableLink} href="/portal/geschiedenis">
          ← {t("back")}
        </Link>
      </p>
      {geplaatst && (
        <div className={styles.success} role="status">
          <strong>{t("orderPlaced", { number: order.orderNumber })}</strong>
          <div style={{ marginTop: 4 }}>{t("orderPlacedNote")}</div>
        </div>
      )}
      <h1 className={styles.pageTitle}>
        {t("orderNumber")} {order.orderNumber}
      </h1>
      <p className={styles.pageIntro}>
        {t("orderDate")}: {formatDate(order.orderDate, language)} · {t("deliveryDate")}:{" "}
        {formatDate(order.requestedDeliveryDate, language)} · {t("status")}:{" "}
        {orderStatusLabel(order.status, t)}
      </p>

      {order.status !== "Geannuleerd" && (
        <section className={styles.card}>
          <OrderProgress
            order={order}
            t={t}
            language={language}
            companyName={profile.organization.name}
            showLink={false}
          />
        </section>
      )}

      {[...blocks.values()].map((block) => {
        const article = articleByCode.get(block.code);
        const variants = article?.variants.filter((variant) => variant.color === block.color) ?? [];
        const colorCode = variants.find((variant) => variant.colorCode)?.colorCode ?? "";
        const image = article ? colorImages.get(colorKey(article.id, block.color)) ?? "" : "";
        const present = block.lines.map((line) => line.size);
        const sizes = [
          ...(article?.sizes ?? []).filter((size) => present.includes(size)),
          ...present.filter((size) => !(article?.sizes ?? []).includes(size)),
        ];
        const bySize = new Map(block.lines.map((line) => [line.size, line]));
        const pieces = block.lines.reduce((sum, line) => sum + Number(line.quantity), 0);
        const delivered = block.lines.reduce((sum, line) => sum + Number(line.deliveredQuantity), 0);
        const amount = block.lines.reduce((sum, line) => sum + Number(line.lineTotal), 0);
        const first = block.lines[0];
        const discount = Number(first.discountPercentage) || 0;
        const waiting = block.lines.filter((line) => (Number(line.waitingQuantity) || 0) > 0);
        const expected = waiting
          .map((line) => line.expectedDate)
          .filter((date): date is string => Boolean(date))
          .sort()[0];
        return (
          <section key={`${block.code}|${block.color}`} className={cart.cartBlock}>
            <div className={cart.cartBlockHead}>
              <div className={cart.cartThumb}>
                {image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={image} alt={`${block.name} ${block.color}`} width={96} height={96} />
                ) : (
                  <span>{block.code}</span>
                )}
              </div>
              <div className={cart.cartBlockTitle}>
                {article ? (
                  <Link
                    className={cart.cartName}
                    href={`/portal/artikel/${article.id}?kleur=${encodeURIComponent(block.color)}`}
                  >
                    {block.code}
                    {colorCode ? `-${colorCode}` : ""} — {block.name}
                  </Link>
                ) : (
                  <span className={cart.cartName}>
                    {block.code} — {block.name}
                  </span>
                )}
                {article?.brand && (
                  <span className={cart.cartMeta}>
                    {t("brand")}: {article.brand}
                  </span>
                )}
                {article?.collection && (
                  <span className={cart.cartMeta}>
                    {t("collection")}: {article.collection}
                  </span>
                )}
                {isOpen && (
                  <span className={`${cart.cartMeta} ${styles.status}`}>
                    {waiting.length ? (
                      <>
                        <span className={`${styles.dot} ${styles.dotWarning}`} />
                        {expected
                          ? t("expectedAround", { date: formatDate(expected, language) })
                          : t("stepWaiting")}
                      </>
                    ) : (
                      <>
                        <span className={`${styles.dot} ${styles.dotSuccess}`} />
                        {t("inStock")}
                      </>
                    )}
                  </span>
                )}
              </div>
              <div className={cart.cartBlockAmount}>{money(amount)}</div>
            </div>
            <div className={cart.tableScroll}>
              <table className={cart.cartTable}>
                <colgroup>
                  <col className={cart.colColor} />
                  <col className={cart.colCode} />
                  {sizes.map((size) => (
                    <col key={size} />
                  ))}
                  <col className={cart.colTotal} />
                  <col className={cart.colPrice} />
                  {discount > 0 && <col className={cart.colTotal} />}
                  <col className={cart.colPrice} />
                </colgroup>
                <thead>
                  <tr>
                    <th>{t("color")}</th>
                    <th>{t("colorCode")}</th>
                    {sizes.map((size) => (
                      <th key={size} className={cart.center}>
                        {size}
                      </th>
                    ))}
                    <th className={cart.right}>{t("total")}</th>
                    <th className={cart.right}>{t("yourPrice")}</th>
                    {discount > 0 && <th className={cart.right}>{t("discount")}</th>}
                    <th className={cart.right}>{t("rrpShort")}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{block.color}</td>
                    <td>{colorCode || "—"}</td>
                    {sizes.map((size) => {
                      const line = bySize.get(size);
                      return (
                        <td key={size} className={cart.center}>
                          {line ? Number(line.quantity) : ""}
                        </td>
                      );
                    })}
                    <td className={cart.right}>{pieces}</td>
                    <td className={cart.right}>{money(Number(first.unitPrice))}</td>
                    {discount > 0 && <td className={cart.right}>{discount}%</td>}
                    <td className={cart.right}>
                      {article ? money(article.recommendedRetailPrice) : "—"}
                    </td>
                  </tr>
                  {delivered > 0 && (
                    <tr>
                      <td className={cart.cartMeta}>{t("delivered")}</td>
                      <td />
                      {sizes.map((size) => (
                        <td key={size} className={`${cart.center} ${cart.cartMeta}`}>
                          {bySize.get(size) ? Number(bySize.get(size)?.deliveredQuantity) : ""}
                        </td>
                      ))}
                      <td className={`${cart.right} ${cart.cartMeta}`}>{delivered}</td>
                      <td />
                      {discount > 0 && <td />}
                      <td />
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}

      <section className={styles.card}>
        <div className={cart.summaryRow}>
          <span>{t("subtotal")}</span>
          <span>{money(order.subtotal)}</span>
        </div>
        <div className={cart.summaryRow}>
          <span>{t("vat")}</span>
          <span>{money(order.vat)}</span>
        </div>
        <div className={`${cart.summaryRow} ${cart.summaryTotal}`}>
          <span>{t("total")}</span>
          <span>{money(order.total)}</span>
        </div>
      </section>

      {order.deliveries.length > 0 && (
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>{t("deliveries")}</h2>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{t("deliveryNumber")}</th>
                <th>{t("orderDate")}</th>
                <th className={styles.number}>{t("quantity")}</th>
              </tr>
            </thead>
            <tbody>
              {order.deliveries.map((delivery) => (
                <tr key={delivery.id}>
                  <td>{delivery.deliveryNumber}</td>
                  <td>{formatDate(delivery.deliveryDate, language)}</td>
                  <td className={styles.number}>{Number(delivery.quantity)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
