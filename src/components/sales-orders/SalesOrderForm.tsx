"use client";

import { isActiveVariant } from "@/lib/variant-activity";

import { useAccess } from "@/lib/access-client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  DetailColumn,
  DetailField,
  DetailHeader,
  DetailNotice,
  DetailSection,
  DetailSections,
  LinesCard,
  TotalsPanel,
  exactButton,
  exactForm,
  exactTable,
} from "@/components/ui/exact-list";
import { getStoredProducts, getColorArticleCode } from "@/lib/articles";
import {
  getColors,
} from "@/lib/master-data";

import {
  getCustomers,
  type Customer,
} from "@/lib/customers";
import { resolveSalesPrice } from "@/lib/price-lists";
import { AgentSignDialog, type OrderSignature } from "@/components/sales-orders/agent-sign-dialog";
import {
  createSalesOrder,
  loadSalesOrderById,
  type SalesOrderStatus,
} from "@/lib/sales";
import styles from "@/app/verkoop/nieuw/new-sales-order.module.css";

type MatrixVariant = {
  id?: string;
  productId: string;
  productName: string;
  productCode: string;
  color: string;
  colorCode: string;
  articleCode: string;
  imageUrl: string;
  variantId: string;
  sku: string;
  size: string;
  availableStock: number;
  unitPrice: number;
  recommendedRetailPrice: number;
};

type MatrixRow = {
  key: string;
  productId: string;
  productName: string;
  articleCode: string;
  color: string;
  imageUrl: string;
  variants: MatrixVariant[];
};

const sizeOrder = [
  "XXS",
  "XS",
  "S",
  "M",
  "L",
  "XL",
  "XXL",
  "3XL",
  "32",
  "34",
  "36",
  "38",
  "40",
  "42",
  "44",
  "46",
  "48",
  "50",
  "52",
  "OS",
];

function rankSize(value: string) {
  const index = sizeOrder.indexOf(value.toUpperCase());

  return index >= 0
    ? index
    : 1000 + (Number(value) || 0);
}

type SalesOrderFormProps = {
  mode?: "create" | "edit";
  orderId?: string;
};

export function SalesOrderForm({
  mode = "create",
  orderId,
}: SalesOrderFormProps) {
  const router = useRouter();

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerId, setCustomerId] = useState("");
  const [requestedDeliveryDate, setRequestedDeliveryDate] = useState("");
  const [status, setStatus] =
    useState<SalesOrderStatus>("Concept");
  // Een al bevestigde order wordt aangevuld met behoud van status;
  // terugzetten naar Concept zou reserveringen laten hangen.
  const [statusLocked, setStatusLocked] = useState(false);
  const access = useAccess();
  const isAgent = Boolean(access?.isAgent);
  const [notes, setNotes] = useState("");
  const [orderNumber, setOrderNumber] = useState("");
  const [variants, setVariants] = useState<MatrixVariant[]>([]);
  const [quantities, setQuantities] = useState<
    Record<string, number>
  >({});
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;

    async function loadData() {
      setLoading(true);
      setError("");

      try {
        const existingOrder =
          mode === "edit" && orderId
            ? await loadSalesOrderById(orderId)
            : null;

        const [customerResult, productResult] = await Promise.all([
          getCustomers(),
          getStoredProducts(),
        ]);

        if (!active) {
          return;
        }

        const activeCustomers = customerResult.filter(
          (customer) => customer.status === "Actief",
        );

        setCustomers(activeCustomers);
        setCustomerId(activeCustomers[0]?.id ?? "");

        const colors = getColors();
        const colorMap = new Map(
          colors.map((color) => [
            color.name.toLowerCase(),
            color.code,
          ]),
        );

        const productIds = productResult.map((product) => product.id);

        const mediaResponse = await fetch(
          "/api/media/products/primary",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            // Per artikel en kleur de foto van die kleur (met de hoofdfoto als
            // terugval), zodat elke kleurregel zijn eigen foto heeft.
            body: JSON.stringify({
              productIds,
              items: productResult.flatMap((product) =>
                [...new Set(product.variants.map((variant) => variant.color))].map((color) => ({
                  productId: product.id,
                  color,
                })),
              ),
            }),
          },
        );

        const mediaByProduct = mediaResponse.ok
          ? ((await mediaResponse.json()) as Record<
              string,
              {
                imageUrl?: string;
              }
            >)
          : {};

        console.log(
          "DEBUG PRODUCT RESULT VARIANT",
          productResult
            .flatMap((p) => p.variants)
            .slice(0,10)
            .map((v) => ({
              color: v.color,
              colorCode: v.colorCode,
              sku: v.sku,
            })),
        );

        const loadedVariants: MatrixVariant[] =
          productResult.flatMap((product) => {
          const primaryImageUrl =
            mediaByProduct[product.id]?.imageUrl ?? "";

          // Uitgezette kleuren/maten niet tonen, behalve als ze al op deze order staan.
          const existingVariantIds = new Set(
            (existingOrder?.lines ?? []).map((line) => line.variantId),
          );

          return product.variants
            .filter(
              (variant) =>
                isActiveVariant(product, variant) ||
                existingVariantIds.has(variant.id),
            )
            .map((variant) => {
            const colorCode =
              variant.colorCode?.trim() ||
              colorMap.get(variant.color.toLowerCase()) ||
              variant.color.slice(0, 3).toUpperCase();

            console.log("COLOR DEBUG", {
              color: variant.color,
              variantColorCode: variant.colorCode,
              resolved: colorCode,
            });

            const masterColor =
              colors.find(
                (color) => color.code === colorCode,
              )?.name ??
              variant.color;

            return {
              productId: product.id,
              productName: product.name,
              productCode: product.code,
              color: masterColor,
              colorCode,
              articleCode: getColorArticleCode(
                product.code,
                colorCode,
              ),
              imageUrl:
                mediaByProduct[`${product.id}::${variant.color.trim().toLowerCase()}`]?.imageUrl ??
                primaryImageUrl,
              variantId: variant.id,
              sku: variant.sku,
              size: variant.size,
              // Bij een agent telt ook wat er nog uit lopende inkoop te
              // verkopen is (open-to-buy), niet alleen de vrije voorraad.
              availableStock:
                typeof (variant as { openToBuy?: number }).openToBuy === "number"
                  ? Math.max(
                      (variant as { openToBuy?: number }).openToBuy ?? 0,
                      variant.physicalStock - variant.reservedStock,
                    )
                  : variant.physicalStock - variant.reservedStock,
              unitPrice: variant.wholesalePrice,
              recommendedRetailPrice:
                variant.recommendedRetailPrice ||
                product.recommendedRetailPrice ||
                0,
            };
          });
        });

        const mergedVariants = [...loadedVariants];

        if (mode === "edit" && existingOrder) {
          existingOrder.lines.forEach((line) => {
            const exists = mergedVariants.some(
              (variant) =>
                variant.variantId === line.variantId ||
                variant.sku === line.sku,
            );

            if (!exists) {
              mergedVariants.push({
                id: String(line.id ?? ""),
                productId: line.productId,
                productName: line.productName,
                productCode: line.productCode ?? "",
                color: line.color,
                colorCode: "",
                articleCode: line.productCode ?? "",
                imageUrl: "",
                variantId: line.variantId,
                sku: line.sku,
                size: line.size,
                availableStock: 0,
                unitPrice: line.unitPrice,
                recommendedRetailPrice:
                  line.recommendedRetailPrice ?? 0,
              });
            }
          });
        }

        setVariants(mergedVariants);


        if (
          mode === "edit" &&
          existingOrder
        ) {
          const existingQuantities =
            existingOrder.lines.reduce(
              (
                result,
                line,
              ) => {
                const matchingVariant =
                  mergedVariants.find(
                    (variant) =>
                      variant.variantId === line.variantId ||
                      variant.sku === line.sku ||
                      (
                        variant.productId === line.productId &&
                        variant.color === line.color &&
                        variant.size === line.size
                      ),
                  );

                if (matchingVariant) {
                  matchingVariant.id = String(line.id ?? "");
                  result[matchingVariant.variantId] =
                    line.quantity;
                }

                return result;
              },
              {} as Record<string, number>,
            );

          console.log(
            "LOADED QUANTITIES",
            existingQuantities,
          );

          setQuantities(existingQuantities);

          setRequestedDeliveryDate(
            existingOrder.requestedDeliveryDate ?? "",
          );

          setNotes(existingOrder.notes ?? "");
          setOrderNumber(existingOrder.orderNumber ?? "");

          setStatus(existingOrder.status);
          setStatusLocked(existingOrder.status !== "Concept");

          const existingCustomer =
            activeCustomers.find(
              (customer) =>
                customer.id === existingOrder.customerId,
            );

          if (existingCustomer) {
            setCustomerId(existingCustomer.id);
          }
        }
      } catch (loadError) {
        if (!active) {
          return;
        }

        setError(
          loadError instanceof Error
            ? loadError.message
            : "De gegevens voor de verkooporder konden niet worden geladen.",
        );
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadData();

    return () => {
      active = false;
    };
  }, []);

  const customer = customers.find(
    (item) => item.id === customerId,
  );

  const rows = useMemo<MatrixRow[]>(() => {
    const query = search.trim().toLowerCase();
    const rowMap = new Map<string, MatrixRow>();

    variants
      .filter((variant) => {
        if (!query) {
          // Without a search term, only show rows already part of this
          // order — the full catalog can be large, and rendering (and
          // loading images for) every product by default made opening an
          // order for editing noticeably slow. Typing a search still finds
          // anything in the catalog to add.
          return quantities[variant.variantId] !== undefined;
        }

        return [
          variant.productName,
          variant.articleCode,
          variant.color,
          variant.sku,
        ]
          .join(" ")
          .toLowerCase()
          .includes(query);
      })
      .forEach((variant) => {
        const key = `${variant.productId}__${variant.color}`;

        const row =
          rowMap.get(key) ??
          {
            key,
            productId: variant.productId,
            productName: variant.productName,
            articleCode: variant.articleCode,
            color: variant.color,
            imageUrl: variant.imageUrl,
            variants: [],
          };

        row.variants.push(variant);
        rowMap.set(key, row);
      });

    return [...rowMap.values()].map((row) => ({
      ...row,
      variants: row.variants.sort(
        (left, right) =>
          rankSize(left.size) - rankSize(right.size),
      ),
    }));
  }, [variants, search, quantities]);

  const allSizes = useMemo(
    () =>
      [
        ...new Set(
          rows.flatMap((row) =>
            row.variants.map((variant) => variant.size),
          ),
        ),
      ].sort((left, right) => rankSize(left) - rankSize(right)),
    [rows],
  );

  const selectedLines = variants
    .filter((variant) =>
      mode === "edit"
        ? quantities[variant.variantId] !== undefined
        : (quantities[variant.variantId] ?? 0) > 0,
    )
    .map((variant) => {
      const quantity = quantities[variant.variantId] ?? 0;

      const price = resolveSalesPrice({
        basePrice: variant.unitPrice,
        customerId: customer?.id ?? "",
        priceListId:
          customer?.priceListId ?? "price-list-standard",
        productId: variant.productId,
        variantId: variant.variantId,
        quantity,
      });

      return {
        ...variant,
        quantity,
        unitPrice: price.unitPrice,
      };
    });

  const totalQuantity = selectedLines.reduce(
    (total, line) => total + line.quantity,
    0,
  );

  const subtotalBeforeDiscount = selectedLines.reduce(
    (total, line) => total + line.quantity * line.unitPrice,
    0,
  );

  const discountPercentage = customer?.discountPercentage ?? 0;

  const subtotal =
    subtotalBeforeDiscount * (1 - discountPercentage / 100);

  function setQuantity(variantId: string, value: string) {
    setQuantities((current) => ({
      ...current,
      [variantId]: Math.max(
        0,
        Number.parseInt(value || "0", 10) || 0,
      ),
    }));
  }

  // Een agent laat de klant tekenen voordat een nieuwe order wordt geplaatst.
  const [signOpen, setSignOpen] = useState(false);

  function startSave() {
    if (isAgent && mode !== "edit") {
      setError("");
      if (!customer) return setError("Selecteer een klant.");
      if (!selectedLines.length) return setError("Vul bij minimaal één maat een aantal in.");
      setSignOpen(true);
      return;
    }
    void handleSave();
  }

  async function handleSave(signed?: OrderSignature) {
    setError("");

    if (!customer) {
      setError("Selecteer een klant.");
      return;
    }

    if (!selectedLines.length) {
      setError("Vul bij minimaal één maat een aantal in.");
      return;
    }

    setSaving(true);

    try {
      if (mode === "edit" && orderId) {
        console.log("SAVE SALES ORDER LINES", selectedLines);

        const response = await fetch(
          `/api/sales-orders/${orderId}`,
          {
            method: "PUT",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              customerId: customer.id,
              customerNumber: customer.customerNumber,
              customerName: customer.companyName,
              contactPerson: customer.contactPerson,
              email: customer.email,
              city: customer.city,
              requestedDeliveryDate,
              status,
              paymentDays: customer.paymentDays,
              paymentDiscountPercentage:
                customer.paymentDiscountPercentage,
              paymentDiscountDays:
                customer.paymentDiscountDays,
              discountPercentage:
                customer.discountPercentage,
              notes,
              lines: selectedLines.map((line) => ({
                id: line.id,
                productId: line.productId,
                productCode: line.articleCode,
                productName: line.productName,
                variantId: line.variantId,
                sku: line.sku,
                color: line.color,
                size: line.size,
                quantity: line.quantity,
                unitPrice: line.unitPrice,
                recommendedRetailPrice:
                  line.recommendedRetailPrice,
                discountPercentage:
                  customer.discountPercentage,
              })),
            }),
          },
        );

        const body = await response.json();

        if (!response.ok) {
          throw new Error(
            body.error ??
              "Order opslaan mislukt.",
          );
        }

        router.push(`/verkoop/${orderId}`);
        return;
      }

      const order = await createSalesOrder({
        customerId: customer.id,
        customerNumber: customer.customerNumber,
        customerName: customer.companyName,
        contactPerson: customer.contactPerson,
        email: customer.email,

        invoiceEmail: customer.invoiceEmail,
        invoiceCc: customer.invoiceCc,
        orderEmail: customer.orderEmail,
        orderCc: customer.orderCc,
        deliveryEmail: customer.deliveryEmail,
        deliveryCc: customer.deliveryCc,

        city: customer.city,
        requestedDeliveryDate,
        status,
        paymentDays: customer.paymentDays,
        paymentDiscountPercentage:
          customer.paymentDiscountPercentage,
        paymentDiscountDays: customer.paymentDiscountDays,
        discountPercentage: customer.discountPercentage,
        notes,
        ...(signed
          ? { signerName: signed.signerName, signatureImage: signed.signature, termsAccepted: signed.termsAccepted, termsVersionId: signed.termsVersionId }
          : {}),
        lines: selectedLines.map((line) => ({
          productId: line.productId,
          productCode: line.articleCode,
          productName: line.productName,
          variantId: line.variantId,
          sku: line.sku,
          color: line.color,
          size: line.size,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          recommendedRetailPrice:
            line.recommendedRetailPrice,
          discountPercentage:
            customer.discountPercentage,
        })),
      });

      router.push(`/verkoop/${order.id}`);
    } catch (saveError) {
      setSignOpen(false);
      setError(
        saveError instanceof Error
          ? saveError.message
          : "De verkooporder kon niet worden opgeslagen.",
      );
    } finally {
      setSaving(false);
    }
  }

  const linesByVariant = new Map(
    selectedLines.map((line) => [line.variantId, line]),
  );
  const title =
    mode === "edit"
      ? `Verkooporder${orderNumber ? ` ${orderNumber}` : ""} bewerken`
      : "Nieuwe verkooporder";
  const backHref = mode === "edit" && orderId ? `/verkoop/${orderId}` : "/verkoop";
  const canSave = !loading && !saving && Boolean(customer) && selectedLines.length > 0;
  const formatMoney = (value: number) =>
    value.toLocaleString("nl-NL", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  return (
    <div>
      {signOpen && customer && (
        <AgentSignDialog
          customerName={customer.companyName}
          defaultSigner={customer.contactPerson}
          busy={saving}
          onCancel={() => setSignOpen(false)}
          onConfirm={(signed) => void handleSave(signed)}
        />
      )}
      <DetailHeader
        breadcrumb={[
          { label: "Overzicht", href: "/" },
          { label: "Verkooporders", href: "/verkoop" },
          { label: mode === "edit" ? "Bewerken" : "Nieuw" },
        ]}
        title={title}
        backHref={backHref}
        actions={
          <>
            <button
              className={exactButton.primary}
              type="button"
              onClick={startSave}
              disabled={!canSave}
            >
              {saving
                ? isAgent
                  ? "Order plaatsen..."
                  : "Opslaan..."
                : isAgent
                  ? mode === "edit"
                    ? "Order opslaan"
                    : "Order plaatsen"
                  : "Opslaan"}
            </button>
            <Link href={backHref} className={exactButton.outline}>
              Annuleren
            </Link>
          </>
        }
      />

      {error && <DetailNotice tone="danger">{error}</DetailNotice>}

      <DetailSections>
        <DetailSection>
          <DetailColumn>
            <DetailField label="Besteld door">
              <select
                className={exactForm.control}
                value={customerId}
                onChange={(event) => setCustomerId(event.target.value)}
                disabled={loading || saving}
              >
                {!customers.length && (
                  <option value="">Geen actieve klanten beschikbaar</option>
                )}
                {customers.map((customerOption) => (
                  <option key={customerOption.id} value={customerOption.id}>
                    {customerOption.customerNumber
                      ? `${customerOption.customerNumber} · `
                      : ""}
                    {customerOption.companyName}
                  </option>
                ))}
              </select>
            </DetailField>
            <DetailField label="Orderstatus">
              <select
                className={exactForm.control}
                value={status}
                onChange={(event) =>
                  setStatus(event.target.value as SalesOrderStatus)
                }
                disabled={saving || statusLocked || isAgent}
              >
                {isAgent ? (
                  <option value={status}>Definitief: wordt direct bevestigd</option>
                ) : statusLocked ? (
                  <option value={status}>{status}</option>
                ) : (
                  <>
                    <option value="Concept">Concept</option>
                    <option value="Bevestigd">Bevestigd</option>
                  </>
                )}
              </select>
            </DetailField>
          </DetailColumn>

          <DetailColumn>
            <DetailField label="Afleverdatum">
              <input
                className={exactForm.control}
                type="date"
                value={requestedDeliveryDate}
                onChange={(event) =>
                  setRequestedDeliveryDate(event.target.value)
                }
                disabled={saving}
              />
            </DetailField>
            <DetailField label="Betalingsconditie">
              {customer ? `${customer.paymentDays} dagen netto` : "—"}
            </DetailField>
          </DetailColumn>

          <DetailColumn>
            <DetailField label="Ordernummer">
              {orderNumber || (
                <span style={{ color: "var(--text-muted)" }}>
                  Wordt bij opslaan toegekend
                </span>
              )}
            </DetailField>
            <DetailField label="Klantkorting">{discountPercentage}%</DetailField>
          </DetailColumn>
        </DetailSection>

        <DetailSection>
          <DetailColumn>
            <DetailField label="Opmerkingen">
              <textarea
                className={exactForm.control}
                rows={2}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                disabled={saving}
                placeholder="Interne notitie"
              />
            </DetailField>
          </DetailColumn>
        </DetailSection>
      </DetailSections>

      <LinesCard>
        <div className={exactForm.linesToolbar}>
          <input
            className={exactForm.control}
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Zoek artikel op artikelnummer, naam of kleur"
            disabled={loading}
          />
        </div>

        {loading ? (
          <div style={{ padding: 24, fontSize: 12 }}>
            Klanten en artikelen laden...
          </div>
        ) : (
          <div className={exactTable.wrap}>
            <table className={exactTable.table}>
              <thead>
                <tr>
                  <th style={{ width: 52 }}>Foto</th>
                  <th>Artikel</th>
                  <th>Omschrijving</th>
                  {allSizes.map((size) => (
                    <th key={size} className={exactTable.right}>
                      {size}
                    </th>
                  ))}
                  <th className={exactTable.right}>Aantal</th>
                  <th className={exactTable.right}>Prijs per eenheid</th>
                  <th className={exactTable.right}>Bedrag excl. btw</th>
                </tr>
              </thead>

              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td
                      colSpan={6 + allSizes.length}
                      style={{
                        padding: 24,
                        textAlign: "center",
                        color: "var(--text-muted)",
                      }}
                    >
                      {search.trim()
                        ? "Geen artikelen gevonden voor deze zoekopdracht."
                        : "Zoek hierboven een artikel om aan de order toe te voegen."}
                    </td>
                  </tr>
                )}

                {rows.map((row) => {
                  const variantsBySize = new Map(
                    row.variants.map((variant) => [variant.size, variant]),
                  );
                  const rowTotal = row.variants.reduce(
                    (total, variant) =>
                      total + (quantities[variant.variantId] ?? 0),
                    0,
                  );
                  const rowAmount = row.variants.reduce((total, variant) => {
                    const line = linesByVariant.get(variant.variantId);
                    return total + (line ? line.quantity * line.unitPrice : 0);
                  }, 0);
                  const firstVariant = row.variants[0];
                  const rowPrice =
                    (firstVariant &&
                      linesByVariant.get(firstVariant.variantId)?.unitPrice) ??
                    firstVariant?.unitPrice ??
                    0;

                  return (
                    <tr key={row.key}>
                      <td style={{ padding: "3px 10px" }}>
                        {row.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={row.imageUrl}
                            alt={row.productName}
                            style={{
                              width: 34,
                              height: 34,
                              objectFit: "cover",
                              borderRadius: 2,
                              border: "1px solid var(--border)",
                              display: "block",
                            }}
                          />
                        ) : (
                          <div
                            style={{
                              width: 34,
                              height: 34,
                              border: "1px dashed var(--border)",
                              borderRadius: 2,
                            }}
                            title="Geen foto"
                          />
                        )}
                      </td>
                      <td>{row.articleCode}</td>
                      <td>
                        {row.productName} · {row.color}
                      </td>

                      {allSizes.map((size) => {
                        const variant = variantsBySize.get(size);
                        return (
                          <td
                            key={size}
                            className={exactTable.right}
                            style={{ padding: "3px 6px" }}
                          >
                            {variant ? (
                              <div>
                                <input
                                  aria-label={`${row.articleCode} maat ${size}`}
                                  className={exactForm.quantity}
                                  type="number"
                                  min="0"
                                  value={quantities[variant.variantId] ?? 0}
                                  onChange={(event) =>
                                    setQuantity(
                                      variant.variantId,
                                      event.target.value,
                                    )
                                  }
                                  disabled={saving}
                                />
                                <small
                                  className={
                                    variant.availableStock <= 5
                                      ? styles.stockLow
                                      : styles.stockHint
                                  }
                                >
                                  vrij {variant.availableStock}
                                </small>
                              </div>
                            ) : (
                              <span className={styles.notAvailable}>—</span>
                            )}
                          </td>
                        );
                      })}

                      <td className={exactTable.right}>
                        <strong>{rowTotal}</strong>
                      </td>
                      <td className={exactTable.right}>{formatMoney(rowPrice)}</td>
                      <td className={exactTable.right}>{formatMoney(rowAmount)}</td>
                    </tr>
                  );
                })}

                {rows.length > 0 && (
                  <tr className={exactTable.total}>
                    <td />
                    <td>Totaal</td>
                    <td />
                    {allSizes.map((size) => (
                      <td key={size} className={exactTable.right}>
                        {selectedLines
                          .filter((line) => line.size === size)
                          .reduce((total, line) => total + line.quantity, 0)}
                      </td>
                    ))}
                    <td className={exactTable.right}>{totalQuantity}</td>
                    <td />
                    <td className={exactTable.right}>
                      {formatMoney(subtotalBeforeDiscount)}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </LinesCard>

      <TotalsPanel
        rows={[
          { label: "Klant", value: customer?.companyName ?? "—" },
          {
            label: "Orderregels",
            value: selectedLines.filter((line) => line.quantity > 0).length,
          },
          { label: "Aantal stuks", value: totalQuantity },
          { label: "Subtotaal", value: formatMoney(subtotalBeforeDiscount) },
          { label: `Korting (${discountPercentage}%)`, value: formatMoney(subtotal - subtotalBeforeDiscount) },
          { label: "Bedrag excl. btw", value: formatMoney(subtotal), grand: true },
        ]}
      />
    </div>
  );
}
