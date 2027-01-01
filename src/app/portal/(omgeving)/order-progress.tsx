import Link from "next/link";
import type { PortalOrder } from "@/lib/portal/server";
import { formatDate, type PortalLanguage, type Translate } from "@/lib/portal/i18n";
import styles from "../portal-app.module.css";

const OPEN_STATUSES = ["Bevestigd", "Gereserveerd"];

/** Hoeveel stuks van een lopende order nog niet op voorraad zijn, en wanneer ze verwacht worden. */
export function waitingInfo(order: PortalOrder) {
  if (!OPEN_STATUSES.includes(order.status)) return { waiting: 0, partly: false, expected: null };
  const waiting = order.lines.reduce((sum, line) => sum + (Number(line.waitingQuantity) || 0), 0);
  const ready = order.lines.reduce((sum, line) => sum + (Number(line.reservedQuantity) || 0), 0);
  // De order is compleet als het laatste artikel binnen is.
  const dates = order.lines
    .map((line) => line.expectedDate)
    .filter((date): date is string => Boolean(date))
    .sort();
  return { waiting, partly: waiting > 0 && ready > 0, expected: dates.at(-1) ?? null };
}

/**
 * Stappen van een order, uit STiTch:
 * Bevestigd = ontvangen; nog niet alles op voorraad = wacht op levering;
 * Gereserveerd = in behandeling; Gereed = ingepakt; Verzonden = onderweg.
 * "Bezorgd" komt met de Sendcloud-koppeling.
 */
export function OrderProgress({
  order,
  t,
  language,
  companyName,
  showLink = true,
}: {
  order: PortalOrder;
  t: Translate;
  language: PortalLanguage;
  companyName: string;
  showLink?: boolean;
}) {
  const info = waitingInfo(order);
  const isWaiting = info.waiting > 0;
  const shippedPartly =
    !["Verzonden"].includes(order.status) && order.deliveries.length > 0;

  const steps: { label: string; note?: string }[] = [{ label: t("stepReceived") }];
  if (isWaiting) {
    steps.push({
      label: info.partly ? t("partlyInStock") : t("stepWaiting"),
      note: info.expected
        ? t("expectedAround", { date: formatDate(info.expected, language) })
        : t("waitingAtCompany", { company: companyName }),
    });
  }
  steps.push(
    { label: t("stepProcessing") },
    { label: t("stepPacked") },
    { label: shippedPartly ? t("partlyShipped") : t("stepShipped") },
    { label: t("stepDelivered") },
  );

  const offset = isWaiting ? 1 : 0;
  let reached = 0;
  if (isWaiting) reached = 1;
  else if (order.status === "Gereserveerd") reached = 1;
  if (order.status === "Gereed") reached = 2 + offset;
  if (order.status === "Verzonden" || shippedPartly) reached = 3 + offset;

  return (
    <div>
      <div className={styles.progressHead}>
        <span>
          {showLink ? (
            <Link className={styles.tableLink} href={`/portal/geschiedenis/order/${order.id}`}>
              {order.orderNumber}
            </Link>
          ) : (
            <strong>{order.orderNumber}</strong>
          )}{" "}
          <span className={styles.muted}>· {formatDate(order.orderDate, language)}</span>
        </span>
        {order.requestedDeliveryDate && (
          <span className={styles.muted}>
            {t("deliveryDate")}: {formatDate(order.requestedDeliveryDate, language)}
          </span>
        )}
      </div>
      <ol
        className={styles.progress}
        style={{ gridTemplateColumns: `repeat(${steps.length}, 1fr)` }}
      >
        {steps.map((step, index) => (
          <li
            key={step.label}
            className={`${styles.step} ${index <= reached ? styles.stepDone : ""} ${
              index === reached ? styles.stepCurrent : ""
            }`}
          >
            <span className={styles.stepDot} />
            {step.label}
            {step.note && <span className={styles.muted}>{step.note}</span>}
          </li>
        ))}
      </ol>
      {reached >= 3 + offset && (
        <p className={styles.muted} style={{ margin: "8px 0 0", textAlign: "right" }}>
          {t("trackTraceSoon")}
        </p>
      )}
    </div>
  );
}
