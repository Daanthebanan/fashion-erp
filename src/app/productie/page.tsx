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
  getProductionOrders,
  getProductionOrderTotals,
  isProductionOrderOverdue,
  type ProductionOrder,
  type ProductionOrderStatus,
} from "@/lib/production";

const STATUSES: ProductionOrderStatus[] = [
  "Concept",
  "Besteld",
  "In productie",
  "Verzonden",
  "Ontvangen",
  "Geannuleerd",
];

function tone(status: ProductionOrderStatus): StatusTone {
  if (status === "Ontvangen") return "success";
  if (status === "In productie" || status === "Verzonden") return "info";
  if (status === "Geannuleerd") return "danger";
  if (status === "Besteld") return "warning";
  return "neutral";
}

const EMPTY_RANGE: DateRangeValue = { from: "", to: "" };
const DEFAULT_FILTERS = {
  search: "",
  supplier: "",
  collection: "",
  orderDate: EMPTY_RANGE,
  deliveryDate: EMPTY_RANGE,
  statuses: STATUSES,
  overdueOnly: false,
};

export default function ProductionPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<ProductionOrder[]>([]);
  const filters = useAppliedFilters(DEFAULT_FILTERS);
  const f = filters.draft;

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOrders(getProductionOrders());
  }, []);

  const options = useMemo(
    () => ({
      supplier: uniqueOptions(orders.map((o) => ({ value: o.supplierName }))),
      collection: uniqueOptions(orders.map((o) => o.collectionCode && { value: o.collectionCode })),
    }),
    [orders],
  );

  const filtered = useMemo(() => {
    const a = filters.applied;
    return orders.filter((order) => {
      if (
        a.search &&
        !matchesWords(
          `${order.productionNumber} ${order.supplierName} ${order.supplierReference} ${order.collectionCode}`,
          a.search,
        )
      ) {
        return false;
      }
      if (a.supplier && !matchesWords(order.supplierName, a.supplier)) return false;
      if (a.collection && !matchesWords(order.collectionCode ?? "", a.collection)) return false;
      if (!inDateRange(order.orderDate, a.orderDate)) return false;
      if (!inDateRange(order.expectedDeliveryDate, a.deliveryDate)) return false;
      if (!a.statuses.includes(order.status)) return false;
      if (a.overdueOnly && !isProductionOrderOverdue(order)) return false;
      return true;
    });
  }, [orders, filters.applied]);

  const columns: ListColumn<ProductionOrder>[] = [
    {
      key: "number",
      header: "Productieorder",
      render: (o) => o.productionNumber,
      sortValue: (o) => o.productionNumber,
    },
    {
      key: "details",
      header: "Details",
      align: "center",
      narrow: true,
      render: (o) => <DetailLink href={`/productie/${o.id}`} />,
    },
    {
      key: "orderDate",
      header: "Orderdatum",
      render: (o) => formatListDate(o.orderDate),
      sortValue: (o) => o.orderDate,
    },
    {
      key: "deliveryDate",
      header: "Geplande levering",
      render: (o) =>
        isProductionOrderOverdue(o) ? (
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
      header: "Stuks",
      align: "right",
      render: (o) => getProductionOrderTotals(o).orderedQuantity,
      sortValue: (o) => getProductionOrderTotals(o).orderedQuantity,
      total: (rows) => sumBy(rows, (o) => getProductionOrderTotals(o).orderedQuantity),
    },
    {
      key: "received",
      header: "Ontvangen",
      align: "right",
      render: (o) => getProductionOrderTotals(o).receivedQuantity,
      sortValue: (o) => getProductionOrderTotals(o).receivedQuantity,
      total: (rows) => sumBy(rows, (o) => getProductionOrderTotals(o).receivedQuantity),
    },
    {
      key: "value",
      header: "Waarde (EUR)",
      align: "right",
      render: (o) => formatAmount(getProductionOrderTotals(o).value),
      sortValue: (o) => getProductionOrderTotals(o).value,
      total: (rows) => formatAmount(sumBy(rows, (o) => getProductionOrderTotals(o).value)),
    },
    {
      key: "status",
      header: "Status",
      render: (o) => <StatusDot label={o.status} tone={tone(o.status)} />,
      sortValue: (o) => STATUSES.indexOf(o.status),
    },
  ];

  return (
    <div>
      <ListHeader
        title="Productie"
        tabs={purchaseTabs("productie")}
        primaryAction={{ label: "Nieuw", href: "/productie/nieuw" }}
        menu={[
          {
            label: "Exporteren naar CSV",
            onClick: () =>
              downloadCsv(
                "stitch-productie.csv",
                ["Productieorder", "Orderdatum", "Geplande levering", "Referentie", "Leverancier", "Collectie", "Stuks", "Ontvangen", "Waarde", "Status"],
                filtered.map((o) => {
                  const t = getProductionOrderTotals(o);
                  return [
                    o.productionNumber,
                    formatListDate(o.orderDate),
                    formatListDate(o.expectedDeliveryDate),
                    o.supplierReference,
                    o.supplierName,
                    o.collectionCode,
                    t.orderedQuantity,
                    t.receivedQuantity,
                    formatAmount(t.value),
                    o.status,
                  ];
                }),
              ),
          },
        ]}
      />

      <ListCard>
        <FilterBar
          search={f.search}
          onSearchChange={(value) => filters.update("search", value)}
          searchPlaceholder="Productieorder, leverancier of collectie"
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
            <FilterField label="Geplande levering">
              <FilterDateRange
                value={f.deliveryDate}
                onChange={(value) => filters.update("deliveryDate", value)}
              />
            </FilterField>
            <FilterField label="Status">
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
            <FilterField label="Collectie">
              <FilterLookup
                value={f.collection}
                onValueChange={(value) => filters.update("collection", value)}
                options={options.collection}
              />
            </FilterField>
          </FilterColumn>
        </FilterBar>

        <DataList
          rows={filtered}
          columns={columns}
          getRowKey={(o) => o.id}
          onRowClick={(o) => router.push(`/productie/${o.id}`)}
          defaultSort={{ key: "deliveryDate", direction: "asc" }}
          emptyMessage="Geen productieorders gevonden."
          footerLeft={<ListLinkButton href="/inkoop">Inkooporders</ListLinkButton>}
        />
      </ListCard>
    </div>
  );
}
