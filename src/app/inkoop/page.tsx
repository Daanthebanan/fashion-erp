"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  DataList,
  DetailLink,
  FilterBar,
  FilterCheck,
  FilterChecks,
  FilterColumn,
  FilterDateRange,
  FilterField,
  FilterLookup,
  ListCard,
  ListHeader,
  ListLinkButton,
  StatusDot,
  downloadCsv,
  formatAmount,
  formatListDate,
  inDateRange,
  matchesWords,
  sumBy,
  uniqueOptions,
  useAppliedFilters,
  type DateRangeValue,
  type ListColumn,
  type StatusTone,
} from "@/components/ui/exact-list";
import { purchaseTabs } from "@/components/ui/exact-list/tabs";
import {
  getPurchaseOrderTotals,
  isPurchaseOrderOverdue,
  type PurchaseOrder,
  type PurchaseOrderStatus,
} from "@/lib/purchasing";

const STATUSES: PurchaseOrderStatus[] = [
  "Concept",
  "Besteld",
  "Deels ontvangen",
  "Ontvangen",
  "Geannuleerd",
];

function tone(status: PurchaseOrderStatus): StatusTone {
  if (status === "Ontvangen") return "success";
  if (status === "Deels ontvangen") return "warning";
  if (status === "Besteld") return "info";
  if (status === "Geannuleerd") return "danger";
  return "neutral";
}

const EMPTY_RANGE: DateRangeValue = { from: "", to: "" };

const DEFAULT_FILTERS = {
  search: "",
  supplier: "",
  orderNumber: "",
  collection: "",
  article: "",
  orderDate: EMPTY_RANGE,
  deliveryDate: EMPTY_RANGE,
  statuses: STATUSES,
  overdueOnly: false,
};

export default function PurchasingPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const filters = useAppliedFilters(DEFAULT_FILTERS);
  const f = filters.draft;

  useEffect(() => {
    async function loadOrders() {
      const response = await fetch("/api/purchase-orders");
      const contentType = response.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        throw new Error("Sessie verlopen. Log opnieuw in.");
      }
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Inkooporders ophalen mislukt.");
      }
      if (Array.isArray(data)) {
        setOrders(
          data.map((order) => ({ ...order, lines: order.lines ?? [] })),
        );
      }
    }

    loadOrders()
      .catch((caught) =>
        setError(caught instanceof Error ? caught.message : String(caught)),
      )
      .finally(() => setLoading(false));
  }, []);

  const options = useMemo(
    () => ({
      supplier: uniqueOptions(orders.map((o) => ({ value: o.supplierName }))),
      orderNumber: uniqueOptions(
        orders.map((o) => ({ value: o.orderNumber, detail: o.supplierName })),
      ),
      collection: uniqueOptions(
        orders.map((o) => o.collectionCode && { value: o.collectionCode }),
      ),
      article: uniqueOptions(
        orders.flatMap((o) =>
          o.lines.map((line) => ({
            value: line.productCode,
            label: line.productName,
            detail: line.productCode,
          })),
        ),
      ),
    }),
    [orders],
  );

  const filtered = useMemo(() => {
    const a = filters.applied;
    return orders.filter((order) => {
      if (
        a.search &&
        !matchesWords(
          `${order.orderNumber} ${order.supplierName} ${order.collectionCode} ${order.supplierReference ?? ""}`,
          a.search,
        )
      ) {
        return false;
      }
      if (a.supplier && !matchesWords(order.supplierName, a.supplier)) return false;
      if (a.orderNumber && !matchesWords(order.orderNumber, a.orderNumber)) return false;
      if (a.collection && !matchesWords(order.collectionCode ?? "", a.collection)) {
        return false;
      }
      if (
        a.article &&
        !order.lines.some((line) =>
          matchesWords(`${line.productCode} ${line.productName}`, a.article),
        )
      ) {
        return false;
      }
      if (!inDateRange(order.orderDate, a.orderDate)) return false;
      if (!inDateRange(order.expectedDeliveryDate, a.deliveryDate)) return false;
      if (!a.statuses.includes(order.status)) return false;
      if (a.overdueOnly && !isPurchaseOrderOverdue(order)) return false;
      return true;
    });
  }, [orders, filters.applied]);

  const columns: ListColumn<PurchaseOrder>[] = [
    {
      key: "orderNumber",
      header: "Ordernummer",
      render: (o) => o.orderNumber,
      sortValue: (o) => o.orderNumber,
    },
    {
      key: "details",
      header: "Details",
      align: "center",
      narrow: true,
      render: (o) => <DetailLink href={`/inkoop/${o.id}`} />,
    },
    {
      key: "orderDate",
      header: "Orderdatum",
      render: (o) => formatListDate(o.orderDate),
      sortValue: (o) => o.orderDate,
    },
    {
      key: "deliveryDate",
      header: "Leverdatum",
      render: (o) =>
        isPurchaseOrderOverdue(o) ? (
          <span style={{ color: "var(--danger)" }} title="Te laat">
            {formatListDate(o.expectedDeliveryDate)}
          </span>
        ) : (
          formatListDate(o.expectedDeliveryDate)
        ),
      sortValue: (o) => o.expectedDeliveryDate,
    },
    {
      key: "reference",
      header: "Uw ref.",
      render: (o) => o.supplierReference,
      sortValue: (o) => o.supplierReference,
    },
    {
      key: "supplier",
      header: "Leverancier",
      render: (o) => o.supplierName,
      sortValue: (o) => o.supplierName,
    },
    {
      key: "collection",
      header: "Collectie",
      render: (o) => o.collectionCode,
      sortValue: (o) => o.collectionCode,
    },
    {
      key: "ordered",
      header: "Besteld",
      align: "right",
      render: (o) => getPurchaseOrderTotals(o).orderedQuantity,
      sortValue: (o) => getPurchaseOrderTotals(o).orderedQuantity,
      total: (rows) => sumBy(rows, (o) => getPurchaseOrderTotals(o).orderedQuantity),
    },
    {
      key: "received",
      header: "Ontvangen",
      align: "right",
      render: (o) => getPurchaseOrderTotals(o).receivedQuantity,
      sortValue: (o) => getPurchaseOrderTotals(o).receivedQuantity,
      total: (rows) => sumBy(rows, (o) => getPurchaseOrderTotals(o).receivedQuantity),
    },
    {
      key: "remaining",
      header: "Open",
      align: "right",
      render: (o) => getPurchaseOrderTotals(o).remainingQuantity,
      sortValue: (o) => getPurchaseOrderTotals(o).remainingQuantity,
      total: (rows) => sumBy(rows, (o) => getPurchaseOrderTotals(o).remainingQuantity),
    },
    {
      key: "value",
      header: "Orderbedrag (EUR)",
      align: "right",
      render: (o) => formatAmount(getPurchaseOrderTotals(o).subtotal),
      sortValue: (o) => getPurchaseOrderTotals(o).subtotal,
      total: (rows) =>
        formatAmount(sumBy(rows, (o) => getPurchaseOrderTotals(o).subtotal)),
    },
    {
      key: "status",
      header: "Orderstatus",
      render: (o) => <StatusDot label={o.status} tone={tone(o.status)} />,
      sortValue: (o) => STATUSES.indexOf(o.status),
    },
    {
      key: "receipt",
      header: "Ontvangststatus",
      render: (o) => {
        const p = getPurchaseOrderTotals(o).receiptProgress;
        return (
          <StatusDot
            label={p >= 100 ? "Volledig" : p > 0 ? `Gedeeltelijk (${p}%)` : "Open"}
            tone={p >= 100 ? "success" : p > 0 ? "warning" : "neutral"}
          />
        );
      },
      sortValue: (o) => getPurchaseOrderTotals(o).receiptProgress,
    },
  ];

  function exportCsv() {
    downloadCsv(
      "stitch-inkooporders.csv",
      [
        "Ordernummer",
        "Orderdatum",
        "Leverdatum",
        "Referentie",
        "Leverancier",
        "Collectie",
        "Besteld",
        "Ontvangen",
        "Open",
        "Orderbedrag",
        "Status",
      ],
      filtered.map((o) => {
        const t = getPurchaseOrderTotals(o);
        return [
          o.orderNumber,
          formatListDate(o.orderDate),
          formatListDate(o.expectedDeliveryDate),
          o.supplierReference,
          o.supplierName,
          o.collectionCode,
          t.orderedQuantity,
          t.receivedQuantity,
          t.remainingQuantity,
          formatAmount(t.subtotal),
          o.status,
        ];
      }),
    );
  }

  return (
    <div>
      <ListHeader
        title="Inkooporders"
        tabs={purchaseTabs("lijst")}
        primaryAction={{ label: "Nieuw", href: "/inkoop/nieuw" }}
        menu={[{ label: "Exporteren naar CSV", onClick: exportCsv }]}
      />

      <ListCard>
        <FilterBar
          search={f.search}
          onSearchChange={(value) => filters.update("search", value)}
          searchPlaceholder="Order, leverancier, collectie of referentie"
          onApply={filters.apply}
          onReset={filters.reset}
        >
          <FilterColumn>
            <FilterField label="Orderdatum">
              <FilterDateRange
                value={f.orderDate}
                onChange={(value) => filters.update("orderDate", value)}
              />
            </FilterField>
            <FilterField label="Leverdatum">
              <FilterDateRange
                value={f.deliveryDate}
                onChange={(value) => filters.update("deliveryDate", value)}
              />
            </FilterField>
            <FilterField label="Orderstatus">
              <FilterChecks
                options={STATUSES}
                value={f.statuses}
                onChange={(value) => filters.update("statuses", value)}
              />
            </FilterField>
            <FilterField label="Levering">
              <FilterCheck
                label="Alleen te laat"
                checked={f.overdueOnly}
                onChange={(value) => filters.update("overdueOnly", value)}
              />
            </FilterField>
          </FilterColumn>
          <FilterColumn>
            <FilterField label="Leverancier">
              <FilterLookup
                value={f.supplier}
                onValueChange={(value) => filters.update("supplier", value)}
                options={options.supplier}
              />
            </FilterField>
            <FilterField label="Ordernummer">
              <FilterLookup
                value={f.orderNumber}
                onValueChange={(value) => filters.update("orderNumber", value)}
                options={options.orderNumber}
              />
            </FilterField>
            <FilterField label="Collectie">
              <FilterLookup
                value={f.collection}
                onValueChange={(value) => filters.update("collection", value)}
                options={options.collection}
              />
            </FilterField>
            <FilterField label="Artikel">
              <FilterLookup
                value={f.article}
                onValueChange={(value) => filters.update("article", value)}
                options={options.article}
              />
            </FilterField>
          </FilterColumn>
        </FilterBar>

        <DataList
          rows={filtered}
          columns={columns}
          getRowKey={(o) => o.id}
          onRowClick={(o) => router.push(`/inkoop/${o.id}`)}
          defaultSort={{ key: "orderDate", direction: "desc" }}
          emptyMessage={
            error || (loading ? "Inkooporders laden..." : "Geen inkooporders gevonden.")
          }
          footerLeft={
            <>
              <ListLinkButton href="/inkoop/totaal">Totaaloverzicht</ListLinkButton>
              <ListLinkButton href="/inkoop/ontvangsten">Ontvangsten</ListLinkButton>
            </>
          }
        />
      </ListCard>
    </div>
  );
}
