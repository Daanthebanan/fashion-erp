"use client";

import Link from "next/link";
import {
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  useParams,
  useRouter,
} from "next/navigation";
import {
  DetailColumn,
  DetailField,
  DetailHeader,
  DetailLines,
  DetailLinkText,
  DetailNotice,
  DetailSection,
  DetailSections,
  LinesCard,
  NotesBox,
  StatusDot,
  TotalsPanel,
  exactButton,
  exactTable,
  formatAmount,
  formatListDate,
  type StatusTone,
} from "@/components/ui/exact-list";
import { DocumentActionButtons } from "@/components/documents/document-action-buttons";
import {
  allocateSalesOrderStock,
  cancelSalesOrder,
  clearSalesOrderChangeNotice,
  confirmSalesOrder,
  declineOrderLineProduction,
  deleteSalesOrder,
  getSalesOrderAvailability,
  loadSalesOrderById,
  getSalesOrderTotals,
  markSalesOrderReady,
  setSalesOrderSubmitted,
  loadMembers,
  describeCreator,
  type OrganizationMember,
  type SalesOrder,
} from "@/lib/sales";
import { useAccess } from "@/lib/access-client";
import { getCustomers, type Customer } from "@/lib/customers";
import styles from "./sales-order-detail.module.css";

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Adressen van de klant. Leveradres en factuuradres vallen terug op het
 * algemene adres als ze niet apart zijn ingevuld.
 */
function customerAddresses(customer: Customer | null, fallbackCity: string) {
  const crm = (customer?.crm ?? {}) as Record<string, unknown>;
  const lines = (prefix: "" | "invoice" | "delivery") => {
    const key = (name: string) =>
      prefix ? `${prefix}${name[0].toUpperCase()}${name.slice(1)}` : name;
    const street = text(crm[key("street")]);
    const number = [text(crm[key("houseNumber")]), text(crm[key("houseNumberAddition")])]
      .filter(Boolean)
      .join("");
    const postalCode = text(crm[key("postalCode")]);
    const city = prefix ? text(crm[key("city")]) : text(customer?.city) || fallbackCity;
    const country = prefix ? text(crm[key("country")]) : text(customer?.country);
    return {
      filled: Boolean(street || postalCode),
      lines: [
        [street, number].filter(Boolean).join(" "),
        [postalCode, city].filter(Boolean).join(" "),
        country && country !== "Nederland" ? country : "",
      ].filter(Boolean),
    };
  };

  const general = lines("");
  const invoice = lines("invoice");
  const delivery = lines("delivery");
  const useDelivery = crm.useDifferentDeliveryAddress === true && delivery.filled;

  return {
    general: general.lines,
    delivery: useDelivery ? delivery.lines : general.lines,
    invoice: invoice.filled ? invoice.lines : general.lines,
  };
}

export default function SalesOrderDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();

  const [order, setOrder] =
    useState<SalesOrder | null>(null);
  const [loaded, setLoaded] =
    useState(false);
  const [error, setError] = useState("");
  const [notification, setNotification] =
    useState("");
  const [decliningKey, setDecliningKey] =
    useState<string | null>(null);
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const access = useAccess();
  const isAgent = Boolean(access?.isAgent);

  useEffect(() => {
    void loadMembers().then(setMembers);
  }, []);

  // Klantkaart ophalen voor de adressen (algemeen, levering, factuur).
  const customerId = order?.customerId;
  useEffect(() => {
    if (!customerId) return;
    void getCustomers()
      .then((all) => setCustomer(all.find((item) => item.id === customerId) ?? null))
      .catch(() => setCustomer(null));
  }, [customerId]);

  useEffect(() => {
    let active = true;

    async function loadOrder() {
      setLoaded(false);
      setError("");

      try {
        const loadedOrder = await loadSalesOrderById(params.id);

        if (active) {
          setOrder(loadedOrder);
        }
      } catch (caughtError) {
        if (active) {
          setOrder(null);
          setError(
            caughtError instanceof Error
              ? caughtError.message
              : "De verkooporder kon niet worden geladen.",
          );
        }
      } finally {
        if (active) {
          setLoaded(true);
        }
      }
    }

    void loadOrder();

    return () => {
      active = false;
    };
  }, [params.id]);


  useEffect(() => {
    if (!notification) {
      return;
    }

    const timeout = window.setTimeout(
      () => setNotification(""),
      3200,
    );

    return () =>
      window.clearTimeout(timeout);
  }, [notification]);

  const totals = useMemo(
    () =>
      order
        ? getSalesOrderTotals(order)
        : null,
    [order],
  );

  const availability = useMemo(
    () =>
      order
        ? getSalesOrderAvailability(order)
        : null,
    [order],
  );

  if (!loaded) {
    return (
      <section className="content-card">
        <div className={styles.loading}>
          Verkooporder laden...
        </div>
      </section>
    );
  }

  if (!order || !totals || !availability) {
    return (
      <section className="content-card">
        <div className={styles.notFound}>
          <h1>
            Verkooporder niet gevonden
          </h1>

          <Link
            href="/verkoop"
            className="button button-primary"
          >
            Terug naar verkoop
          </Link>
        </div>
      </section>
    );
  }

  const affectedLines = order.lines.filter(
    (line) => line.productionNote,
  );

  async function execute(
    action: () => Promise<SalesOrder>,
    successMessage?: string,
  ) {
    setError("");

    try {
      const updated = await action();
      setOrder(updated);

      if (successMessage) {
        setNotification(successMessage);
      }
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "De actie kon niet worden uitgevoerd.",
      );
    }
  }

  async function handleDeclineProduction(
    productId: string,
    color: string,
  ) {
    if (!order) return;

    const key = `${productId}__${color}`;
    setDecliningKey(key);

    await execute(
      () =>
        declineOrderLineProduction(
          order.id,
          productId,
          color,
        ),
      "Aantallen op 0 gezet en voorraad vrijgegeven.",
    );

    setDecliningKey(null);
  }

  async function handleDelete() {
    if (!order) {
      setError("Verkooporder niet gevonden.");
      return;
    }

    if (
      !window.confirm(
        "Weet je zeker dat je deze conceptorder wilt verwijderen?",
      )
    ) {
      return;
    }

    try {
      await deleteSalesOrder(order.id);
      router.push("/verkoop");
      router.refresh();
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "De order kon niet worden verwijderd.",
      );
    }
  }

  function handleCancel() {
    if (!order) {
      setError("Verkooporder niet gevonden.");
      return;
    }

    if (
      !window.confirm(
        "Weet je zeker dat je deze order wilt annuleren?",
      )
    ) {
      return;
    }

    void execute(
      () => cancelSalesOrder(order.id),
      "De verkooporder is geannuleerd.",
    );
  }

  function handleAllocate() {
    if (!order) {
      setError("Verkooporder niet gevonden.");
      return;
    }

    void execute(
      () =>
        allocateSalesOrderStock(order.id),
      "De beschikbare voorraad is opnieuw over de order verdeeld.",
    );
  }

  const addresses = customerAddresses(customer, order.city);

  const canEdit =
    ["Concept", "Bevestigd", "Gereserveerd"].includes(order.status) ||
    affectedLines.length > 0;
  const canDeliver =
    !["Concept", "Verzonden", "Geannuleerd"].includes(order.status) &&
    order.lines.some((line) => line.reservedQuantity > 0);
  const canRemove =
    !isAgent &&
    ["Concept", "Bevestigd", "Gereserveerd", "Gereed"].includes(order.status);
  const deliveryStatus =
    totals.quantity > 0 && totals.deliveredQuantity >= totals.quantity
      ? "Volledig"
      : totals.deliveredQuantity > 0
        ? "Gedeeltelijk"
        : "Open";

  const preferredSizeOrder = [
    "XXXS", "XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL",
  ];
  const sizes = Array.from(new Set(order.lines.map((line) => line.size))).sort(
    (a, b) => {
      const aIndex = preferredSizeOrder.indexOf(a.toUpperCase());
      const bIndex = preferredSizeOrder.indexOf(b.toUpperCase());
      if (aIndex !== -1 && bIndex !== -1) return aIndex - bIndex;
      if (aIndex !== -1) return -1;
      if (bIndex !== -1) return 1;
      return a.localeCompare(b, "nl", { numeric: true });
    },
  );

  type LineGroup = {
    productId: string;
    productCode: string;
    productName: string;
    color: string;
    unitPrice: number;
    discountPercentage: number;
    productionNote?: string;
    lines: typeof order.lines;
  };
  const groups = Array.from(
    order.lines
      .reduce((map, line) => {
        const key = `${line.productId}__${line.color}`;
        const existing = map.get(key);
        if (existing) {
          existing.lines.push(line);
          // Melding kan op één maat staan: toon de eerste die er is.
          if (!existing.productionNote && line.productionNote) {
            existing.productionNote = line.productionNote;
          }
        } else {
          map.set(key, {
            productId: line.productId,
            productCode: line.productCode,
            productName: line.productName,
            color: line.color,
            unitPrice: line.unitPrice,
            discountPercentage: line.discountPercentage,
            productionNote: line.productionNote,
            lines: [line],
          });
        }
        return map;
      }, new Map<string, LineGroup>())
      .values(),
  );

  const toConfirm = order.status === "Concept" && Boolean(order.submittedAt);
  const statusTone: StatusTone = toConfirm
    ? "warning"
    : order.status === "Verzonden" || order.status === "Gereed"
      ? "success"
      : order.status === "Gereserveerd"
        ? "info"
        : order.status === "Geannuleerd"
          ? "danger"
          : "neutral";

  return (
    <div>
      <DetailHeader
        breadcrumb={[
          { label: "Overzicht", href: "/" },
          { label: "Verkooporders", href: "/verkoop" },
          { label: "Verkooporder" },
        ]}
        title="Verkooporder"
        backHref="/verkoop"
        actions={
          isAgent ? (
            <>
              {order.submittedAt && (
                <a
                  className={exactButton.outline}
                  href={`mailto:${access?.organizationEmail ?? ""}?subject=${encodeURIComponent(`Wijziging order ${order.orderNumber}`)}&body=${encodeURIComponent(`Beste ${access?.organizationName || "Ophea"},\n\nGraag de volgende wijziging in order ${order.orderNumber} (${order.customerName}):\n\n\nMet vriendelijke groet,\n${access?.fullName || access?.email || ""}${access?.agencyName ? `\n${access.agencyName}` : ""}`)}`}
                >
                  Wijziging doorgeven
                </a>
              )}
              {order.status === "Concept" && !order.submittedAt && (
                <>
                  <button
                    className={exactButton.primary}
                    type="button"
                    onClick={() =>
                      void execute(
                        () => setSalesOrderSubmitted(order.id, true),
                        "De order is geplaatst en bevestigd.",
                      )
                    }
                  >
                    Order opnieuw plaatsen
                  </button>
                  <Link
                    href={`/verkoop/${order.id}/bewerken`}
                    className={exactButton.outline}
                  >
                    Bewerken
                  </Link>
                </>
              )}
            </>
          ) : (
          <>
            {order.status === "Concept" && (
              <button
                className={exactButton.primary}
                type="button"
                onClick={() =>
                  void execute(
                    () => confirmSalesOrder(order.id),
                    "De verkooporder is bevestigd. Voorraad is nog niet verplicht.",
                  )
                }
              >
                Order bevestigen
              </button>
            )}

            {order.status === "Bevestigd" && (
              <button
                className={exactButton.primary}
                type="button"
                onClick={handleAllocate}
              >
                Voorraad alloceren
              </button>
            )}

            {order.status === "Gereserveerd" && (
              <button
                className={exactButton.primary}
                type="button"
                onClick={() =>
                  void execute(
                    () => markSalesOrderReady(order.id),
                    "De verkooporder is gereedgemeld.",
                  )
                }
              >
                Gereedmelden
              </button>
            )}

            {canEdit && (
              <Link
                href={`/verkoop/${order.id}/bewerken`}
                className={exactButton.outline}
              >
                Bewerken
              </Link>
            )}

            <DocumentActionButtons
              referenceId={order.id}
              documentType="SALES_ORDER_CONFIRMATION"
              printLabel="Orderbevestiging afdrukken"
              emailLabel="Orderbevestiging e-mailen"
              printButtonClassName={exactButton.outline}
              emailButtonClassName={exactButton.outline}
              onSent={() => {
                if (order.status === "Concept") {
                  void execute(
                    () => confirmSalesOrder(order.id),
                    "De orderbevestiging is verstuurd en de order is bevestigd.",
                  );
                } else if (order.changedAfterConfirmationAt) {
                  void execute(
                    () => clearSalesOrderChangeNotice(order.id),
                    "De aangepaste orderbevestiging is verstuurd.",
                  );
                } else {
                  setNotification("De orderbevestiging is verstuurd.");
                }
              }}
            />

            <DocumentActionButtons
              referenceId={order.id}
              documentType="PACKING_SLIP"
              printLabel="Pakbon afdrukken"
              emailLabel="Pakbon e-mailen"
              printButtonClassName={exactButton.outline}
              emailButtonClassName={exactButton.outline}
              onSent={() => setNotification("De pakbon is verstuurd.")}
            />

            {canDeliver && (
              <Link
                href={`/verkoop/${order.id}/leveren`}
                className={exactButton.outline}
              >
                Leveren
              </Link>
            )}

            {canRemove && (
              <button
                type="button"
                className={exactButton.danger}
                onClick={
                  order.status === "Concept" ? handleDelete : handleCancel
                }
              >
                {order.status === "Concept" ? "Verwijderen" : "Annuleren"}
              </button>
            )}
          </>
          )
        }
      />

      {notification && (
        <DetailNotice tone="success">{notification}</DetailNotice>
      )}

      {error && <DetailNotice tone="danger">{error}</DetailNotice>}

      {affectedLines.length > 0 && (
        <DetailNotice tone="warning">
          {affectedLines.length === 1
            ? "1 orderregel wordt niet meer geproduceerd en moet worden aangepast."
            : `${affectedLines.length} orderregels worden niet meer geproduceerd en moeten worden aangepast.`}
        </DetailNotice>
      )}

      {toConfirm && order.submittedAt && (
        <DetailNotice tone="warning">
          <strong>{isAgent ? "Nog niet bevestigd." : "Te bevestigen."}</strong>{" "}
          Geplaatst op{" "}
          {new Intl.DateTimeFormat("nl-NL", {
            dateStyle: "short",
            timeStyle: "short",
          }).format(new Date(order.submittedAt))}{" "}
          door {describeCreator(order, members)}.
          {isAgent
            ? " Deze order is geplaatst vóór de nieuwe werkwijze; Ophea bevestigt hem nog. Moet er iets veranderen? Gebruik ‘Wijziging doorgeven’."
            : " Controleer de order, pas hem zo nodig aan en bevestig hem."}
        </DetailNotice>
      )}

      {order.changedAfterConfirmationAt && order.status !== "Concept" && (
        <DetailNotice tone="warning">
          <strong>Gewijzigd na bevestiging.</strong> Deze order is aangepast op{" "}
          {new Intl.DateTimeFormat("nl-NL", {
            dateStyle: "short",
            timeStyle: "short",
          }).format(new Date(order.changedAfterConfirmationAt))}
          . Verstuur de orderbevestiging opnieuw naar de klant.
        </DetailNotice>
      )}

      {order.status === "Bevestigd" && !isAgent && availability.backorderQuantity > 0 && (
        <DetailNotice
          action={
            <button
              type="button"
              className={exactButton.outline}
              onClick={handleAllocate}
            >
              Beschikbare voorraad alloceren
            </button>
          }
        >
          <strong>Voororder / backorder.</strong> Deze order is bevestigd, maar
          nog niet volledig op voorraad. De orderbevestiging mag wel direct naar
          de klant.
        </DetailNotice>
      )}

      <DetailSections>
        <DetailSection>
          <DetailColumn>
            <DetailField label="Besteld door">
              <DetailLines
                lines={[
                  <DetailLinkText
                    key="name"
                    href={`/klanten?klant=${encodeURIComponent(order.customerId)}`}
                  >
                    <strong>
                      {order.customerNumber} · {order.customerName}
                    </strong>
                  </DetailLinkText>,
                  ...addresses.general,
                  order.contactPerson,
                  order.orderEmail || order.email,
                  order.orderCc && `cc: ${order.orderCc}`,
                ]}
              />
            </DetailField>
          </DetailColumn>
          <DetailColumn>
            <DetailField label="Leveren aan">
              <DetailLines
                lines={[
                  <strong key="name">{order.customerName}</strong>,
                  ...addresses.delivery,
                  order.deliveryEmail,
                  order.deliveryCc && `cc: ${order.deliveryCc}`,
                ]}
              />
            </DetailField>
          </DetailColumn>
          <DetailColumn>
            <DetailField label="Factuur voor">
              <DetailLines
                lines={[
                  <strong key="name">{order.customerName}</strong>,
                  ...addresses.invoice,
                  order.invoiceEmail,
                  order.invoiceCc && `cc: ${order.invoiceCc}`,
                ]}
              />
            </DetailField>
          </DetailColumn>
        </DetailSection>

        <DetailSection>
          <DetailColumn>
            <DetailField label="Orderdatum" boxed>
              {formatListDate(order.orderDate) || "—"}
            </DetailField>
            <DetailField label="Orderstatus">
              <StatusDot
                label={toConfirm ? "Te bevestigen" : order.status}
                tone={statusTone}
              />
            </DetailField>
            <DetailField label="Betalingsconditie">
              {order.paymentDays} dagen netto
              {order.paymentDiscountPercentage > 0
                ? `, ${order.paymentDiscountPercentage.toLocaleString("nl-NL")}% korting binnen ${order.paymentDiscountDays} dagen`
                : ""}
            </DetailField>
            <DetailField label="Klantkorting">
              {(order.discountPercentage ?? 0).toLocaleString("nl-NL")}%
            </DetailField>
          </DetailColumn>

          <DetailColumn>
            <DetailField label="Afleverdatum" boxed>
              {formatListDate(order.requestedDeliveryDate) || "—"}
            </DetailField>
            <DetailField label="Leverstatus">
              <StatusDot
                label={deliveryStatus}
                tone={
                  deliveryStatus === "Volledig"
                    ? "success"
                    : deliveryStatus === "Gedeeltelijk"
                      ? "warning"
                      : "neutral"
                }
              />
            </DetailField>
            <DetailField label="Gereserveerd">
              {availability.reservedQuantity} van {availability.openQuantity}{" "}
              openstaand ({availability.allocationPercentage}%)
            </DetailField>
            <DetailField label="Voororder / tekort">
              {availability.backorderQuantity}
            </DetailField>
          </DetailColumn>

          <DetailColumn>
            <DetailField label="Ordernummer" boxed>
              {order.orderNumber}
            </DetailField>
            <DetailField label="Aangemaakt door">
              {describeCreator(order, members)}
            </DetailField>
            <DetailField label="Besteld">{totals.quantity} stuks</DetailField>
            <DetailField label="Geleverd">
              {totals.deliveredQuantity} stuks
            </DetailField>
            <DetailField label="Orderwaarde">
              € {formatAmount(totals.total)} incl. btw
            </DetailField>
          </DetailColumn>
        </DetailSection>
      </DetailSections>

      <LinesCard>
        <div className={exactTable.wrap}>
          <table className={exactTable.table}>
            <thead>
              <tr>
                <th className={exactTable.right}>#</th>
                <th>Artikel</th>
                <th>Omschrijving</th>
                <th>Kleur</th>
                {sizes.map((size) => (
                  <th key={size} className={exactTable.right}>
                    {size}
                  </th>
                ))}
                <th className={exactTable.right}>Aantal</th>
                <th className={exactTable.right}>Prijs per eenheid</th>
                <th className={exactTable.right}>Korting (%)</th>
                <th className={exactTable.right}>Nettoprijs</th>
                <th className={exactTable.right}>Bedrag excl. btw</th>
              </tr>
            </thead>

            <tbody>
              {groups.map((group, index) => {
                const quantityBySize = new Map<string, number>();
                group.lines.forEach((line) => {
                  quantityBySize.set(
                    line.size,
                    (quantityBySize.get(line.size) ?? 0) + line.quantity,
                  );
                });
                const totalQuantity = Array.from(quantityBySize.values()).reduce(
                  (sum, value) => sum + value,
                  0,
                );
                const netPrice =
                  group.unitPrice * (1 - group.discountPercentage / 100);
                const lineTotal = totalQuantity * netPrice;
                const reducedQuantity = group.lines.reduce(
                  (sum, line) =>
                    sum +
                    Math.max(
                      0,
                      (line.originalQuantity ?? line.quantity) - line.quantity,
                    ),
                  0,
                );
                const isDeclined = reducedQuantity > 0;
                const groupKey = `${group.productId}__${group.color}`;

                return (
                  <tr
                    key={groupKey}
                    className={isDeclined ? styles.declinedRow : undefined}
                  >
                    <td className={exactTable.right}>{index + 1}</td>
                    <td>{group.productCode}</td>
                    <td>
                      {group.productName}
                      {group.productionNote && (
                        <div className={styles.productionWarning}>
                          {group.productionNote}
                        </div>
                      )}
                      {isDeclined ? (
                        <div className={styles.declinedNote}>
                          -{reducedQuantity} stuks niet geproduceerd
                        </div>
                      ) : (
                        group.productionNote && (
                          <button
                            type="button"
                            className={styles.declineButton}
                            disabled={decliningKey === groupKey}
                            onClick={() =>
                              handleDeclineProduction(
                                group.productId,
                                group.color,
                              )
                            }
                          >
                            {decliningKey === groupKey
                              ? "Bezig..."
                              : "Zet op 0"}
                          </button>
                        )
                      )}
                    </td>
                    <td>{group.color}</td>
                    {sizes.map((size) => (
                      <td key={size} className={exactTable.right}>
                        {quantityBySize.get(size) ?? 0}
                      </td>
                    ))}
                    <td className={exactTable.right}>
                      <strong>{totalQuantity}</strong>
                    </td>
                    <td className={exactTable.right}>
                      {formatAmount(group.unitPrice)}
                    </td>
                    <td className={exactTable.right}>
                      {formatAmount(group.discountPercentage)}
                    </td>
                    <td className={exactTable.right}>{formatAmount(netPrice)}</td>
                    <td className={exactTable.right}>
                      {formatAmount(lineTotal)}
                    </td>
                  </tr>
                );
              })}

              <tr className={exactTable.total}>
                <td />
                <td>Totaal</td>
                <td />
                <td />
                {sizes.map((size) => (
                  <td key={size} className={exactTable.right}>
                    {order.lines
                      .filter((line) => line.size === size)
                      .reduce((sum, line) => sum + line.quantity, 0)}
                  </td>
                ))}
                <td className={exactTable.right}>{totals.quantity}</td>
                <td />
                <td />
                <td />
                <td className={exactTable.right}>
                  {formatAmount(totals.subtotal)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </LinesCard>

      <TotalsPanel
        rows={[
          {
            label: "Subtotaal",
            value: formatAmount(totals.subtotalBeforeDiscount),
          },
          {
            label: "Korting",
            value: formatAmount(-totals.discountAmount),
          },
          {
            label: "Bedrag excl. btw",
            value: formatAmount(totals.subtotal),
          },
          { label: "Btw (21%)", value: formatAmount(totals.vat) },
          { label: "Totaal", value: formatAmount(totals.total), grand: true },
        ]}
      />

      {order.notes && (
        <NotesBox title="Interne notitie">{order.notes}</NotesBox>
      )}
    </div>
  );
}
