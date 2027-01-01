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
  formatAmount,
  formatListDate,
  inDateRange,
  matchesWords,
  sumBy,
  type DateRangeValue,
  type ListColumn,
  type LookupOption,
  type StatusTone,
} from "@/components/ui/exact-list";
import { useAccess } from "@/lib/access-client";
import {
  loadSalesOrders,
  loadMembers,
  describeCreator,
  type OrganizationMember,
  getSalesOrderTotals,
  type SalesOrder,
  type SalesOrderStatus,
} from "@/lib/sales";

const ORDER_STATUSES: SalesOrderStatus[] = [
  "Concept",
  "Bevestigd",
  "Gereserveerd",
  "Gereed",
  "Verzonden",
  "Geannuleerd",
];

type DeliveryStatus = "Open" | "Gedeeltelijk" | "Volledig";
const DELIVERY_STATUSES: DeliveryStatus[] = ["Open", "Gedeeltelijk", "Volledig"];

function getTone(status: SalesOrderStatus): StatusTone {
  if (status === "Verzonden" || status === "Gereed") return "success";
  if (status === "Gereserveerd") return "info";
  if (status === "Geannuleerd") return "danger";
  return "neutral";
}

function getDeliveryStatus(order: SalesOrder): DeliveryStatus {
  const totals = getSalesOrderTotals(order);
  if (totals.quantity > 0 && totals.deliveredQuantity >= totals.quantity) {
    return "Volledig";
  }
  if (totals.deliveredQuantity > 0) return "Gedeeltelijk";
  return "Open";
}

function getDeliveryTone(status: DeliveryStatus): StatusTone {
  if (status === "Volledig") return "success";
  if (status === "Gedeeltelijk") return "warning";
  return "neutral";
}

type Filters = {
  customer: string;
  orderNumber: string;
  article: string;
  city: string;
  orderDate: DateRangeValue;
  deliveryDate: DateRangeValue;
  statuses: SalesOrderStatus[];
  deliveryStatuses: DeliveryStatus[];
  onlyToConfirm: boolean;
};

const EMPTY_RANGE: DateRangeValue = { from: "", to: "" };

// Standaard alles zichtbaar, zodat de lijst hetzelfde toont als voorheen.
const DEFAULT_FILTERS: Filters = {
  customer: "",
  orderNumber: "",
  article: "",
  city: "",
  orderDate: EMPTY_RANGE,
  deliveryDate: EMPTY_RANGE,
  statuses: ORDER_STATUSES,
  deliveryStatuses: DELIVERY_STATUSES,
  onlyToConfirm: false,
};

function isToConfirm(order: SalesOrder) {
  // Concepten die een agent heeft klaargezet en nog bevestigd moeten worden.
  return order.status === "Concept" && Boolean(order.submittedAt);
}

function includes(value: string | undefined | null, query: string) {
  return !query || matchesWords(String(value ?? ""), query);
}

export default function SalesPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<SalesOrder[]>([]);
  const [loading, setLoading] = useState(true);
  // Concept-filters (wat je invult) en toegepaste filters (pas na "Toepassen").
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [appliedSearch, setAppliedSearch] = useState("");
  const [applied, setApplied] = useState<Filters>(DEFAULT_FILTERS);
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const access = useAccess();
  const isAgent = Boolean(access?.isAgent);

  // Vanaf het dashboard ("Opnieuw bevestigen" / te bevestigen) met ?filter=te-bevestigen.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("filter") === "te-bevestigen") {
      const next = { ...DEFAULT_FILTERS, onlyToConfirm: true };
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFilters(next);
      setApplied(next);
    }
  }, []);

  useEffect(() => {
    void loadSalesOrders()
      .then(setOrders)
      .finally(() => setLoading(false));
    void loadMembers().then(setMembers);
  }, []);

  function update<K extends keyof Filters>(key: K, value: Filters[K]) {
    setFilters((current) => ({ ...current, [key]: value }));
  }

  // Suggesties voor de opzoekvelden, uit de geladen orders.
  const lookupOptions = useMemo(() => {
    const unique = (items: LookupOption[]) =>
      Array.from(new Map(items.map((item) => [item.value, item])).values()).sort(
        (a, b) => (a.label ?? a.value).localeCompare(b.label ?? b.value, "nl"),
      );
    return {
      customer: unique(
        orders.map((order) => ({
          value: order.customerName,
          detail: order.customerNumber,
        })),
      ),
      orderNumber: unique(
        orders.map((order) => ({
          value: order.orderNumber,
          detail: order.customerName,
        })),
      ),
      article: unique(
        orders.flatMap((order) =>
          order.lines.map((line) => ({
            value: line.productCode,
            label: line.productName,
            detail: line.productCode,
          })),
        ),
      ),
      city: unique(
        orders
          .filter((order) => order.city)
          .map((order) => ({ value: order.city })),
      ),
    };
  }, [orders]);

  function applyFilters() {
    setAppliedSearch(search);
    setApplied(filters);
  }

  function resetFilters() {
    setSearch("");
    setFilters(DEFAULT_FILTERS);
    setAppliedSearch("");
    setApplied(DEFAULT_FILTERS);
  }

  const filteredOrders = useMemo(() => {
    const filters = applied;
    const query = appliedSearch.trim().toLowerCase();
    const customer = filters.customer.trim().toLowerCase();
    const orderNumber = filters.orderNumber.trim().toLowerCase();
    const article = filters.article.trim().toLowerCase();
    const city = filters.city.trim().toLowerCase();

    return orders.filter((order) => {
      if (
        query &&
        !includes(order.orderNumber, query) &&
        !includes(order.customerName, query) &&
        !includes(order.customerNumber, query) &&
        !includes(describeCreator(order, members), query)
      ) {
        return false;
      }
      if (
        customer &&
        !includes(order.customerName, customer) &&
        !includes(order.customerNumber, customer)
      ) {
        return false;
      }
      if (!includes(order.orderNumber, orderNumber)) return false;
      if (!includes(order.city, city)) return false;
      if (
        article &&
        !order.lines.some(
          (line) =>
            includes(line.productCode, article) ||
            includes(line.productName, article) ||
            includes(line.sku, article),
        )
      ) {
        return false;
      }
      if (!inDateRange(order.orderDate, filters.orderDate)) return false;
      if (!inDateRange(order.requestedDeliveryDate, filters.deliveryDate)) {
        return false;
      }
      if (filters.onlyToConfirm && !isToConfirm(order)) return false;
      if (!filters.statuses.includes(order.status)) return false;
      if (!filters.deliveryStatuses.includes(getDeliveryStatus(order))) {
        return false;
      }
      return true;
    });
  }, [orders, appliedSearch, applied, members]);

  const toConfirmCount = orders.filter(isToConfirm).length;

  const columns: ListColumn<SalesOrder>[] = [
    {
      key: "orderNumber",
      header: "Ordernummer",
      render: (order) =>
        order.source === "klantomgeving" ? (
          <span title={order.placedBy ? `Geplaatst door ${order.placedBy}` : undefined}>
            {order.orderNumber}{" "}
            <span style={{ marginLeft: 6, padding: "1px 7px", borderRadius: 999, background: "#e8f0fe", color: "#1a56db", fontSize: 11, fontWeight: 600, whiteSpace: "nowrap" }}>
              Klantomgeving
            </span>
          </span>
        ) : (
          order.orderNumber
        ),
      sortValue: (order) => order.orderNumber,
    },
    {
      key: "details",
      header: "Details",
      align: "center",
      narrow: true,
      render: (order) => (
        <DetailLink href={`/verkoop/${encodeURIComponent(order.id)}`} />
      ),
    },
    {
      key: "orderDate",
      header: "Orderdatum",
      render: (order) => formatListDate(order.orderDate),
      sortValue: (order) => order.orderDate,
    },
    {
      key: "deliveryDate",
      header: "Afleverdatum",
      render: (order) => formatListDate(order.requestedDeliveryDate),
      sortValue: (order) => order.requestedDeliveryDate,
    },
    {
      key: "customer",
      header: "Besteld door",
      render: (order) => (
        <>
          <span style={{ display: "inline-block", minWidth: 72, paddingRight: 8 }}>
            {order.customerNumber}
          </span>
          {order.customerName}
        </>
      ),
      sortValue: (order) => order.customerName,
    },
    {
      key: "city",
      header: "Plaats",
      render: (order) => order.city,
      sortValue: (order) => order.city,
    },
    {
      key: "createdBy",
      header: "Aangemaakt door",
      render: (order) => describeCreator(order, members),
      sortValue: (order) => describeCreator(order, members),
    },
    {
      key: "lines",
      header: "Regels",
      align: "right",
      render: (order) => order.lines.length,
      sortValue: (order) => order.lines.length,
      total: (rows) => sumBy(rows, (order) => order.lines.length),
    },
    {
      key: "quantity",
      header: "Aantal",
      align: "right",
      render: (order) => getSalesOrderTotals(order).quantity,
      sortValue: (order) => getSalesOrderTotals(order).quantity,
      total: (rows) => sumBy(rows, (order) => getSalesOrderTotals(order).quantity),
    },
    {
      key: "subtotal",
      header: "Orderbedrag (EUR)",
      align: "right",
      render: (order) => formatAmount(getSalesOrderTotals(order).subtotal),
      sortValue: (order) => getSalesOrderTotals(order).subtotal,
      total: (rows) =>
        formatAmount(sumBy(rows, (order) => getSalesOrderTotals(order).subtotal)),
    },
    {
      key: "total",
      header: "Orderbedrag (+ btw)",
      align: "right",
      render: (order) => formatAmount(getSalesOrderTotals(order).total),
      sortValue: (order) => getSalesOrderTotals(order).total,
      total: (rows) =>
        formatAmount(sumBy(rows, (order) => getSalesOrderTotals(order).total)),
    },
    {
      key: "status",
      header: "Orderstatus",
      render: (order) =>
        isToConfirm(order) ? (
          <StatusDot label="Te bevestigen" tone="warning" />
        ) : (
          <StatusDot label={order.status} tone={getTone(order.status)} />
        ),
      sortValue: (order) => ORDER_STATUSES.indexOf(order.status),
    },
    {
      key: "deliveryStatus",
      header: "Leverstatus",
      render: (order) => {
        const status = getDeliveryStatus(order);
        return <StatusDot label={status} tone={getDeliveryTone(status)} />;
      },
      sortValue: (order) => DELIVERY_STATUSES.indexOf(getDeliveryStatus(order)),
    },
  ];

  function exportCsv() {
    const header = [
      "Ordernummer",
      "Orderdatum",
      "Afleverdatum",
      "Klantnummer",
      "Klant",
      "Plaats",
      "Aantal",
      "Orderbedrag excl. btw",
      "Orderbedrag incl. btw",
      "Orderstatus",
      "Leverstatus",
    ];
    const lines = filteredOrders.map((order) => {
      const totals = getSalesOrderTotals(order);
      return [
        order.orderNumber,
        formatListDate(order.orderDate),
        formatListDate(order.requestedDeliveryDate),
        order.customerNumber,
        order.customerName,
        order.city,
        totals.quantity,
        formatAmount(totals.subtotal),
        formatAmount(totals.total),
        order.status,
        getDeliveryStatus(order),
      ]
        .map((value) => `"${String(value ?? "").replaceAll('"', '""')}"`)
        .join(";");
    });
    const blob = new Blob(
      [`\uFEFF${[header.join(";"), ...lines].join("\n")}`],
      { type: "text/csv;charset=utf-8" },
    );
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "stitch-verkooporders.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div>
      <ListHeader
        title="Verkooporders"
        primaryAction={{ label: "Nieuw", href: "/verkoop/nieuw" }}
        menu={[{ label: "Exporteren naar CSV", onClick: exportCsv }]}
      />

      <ListCard>
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Ordernummer, klant of aangemaakt door"
          onApply={applyFilters}
          onReset={resetFilters}
        >
          <FilterColumn>
            <FilterField label="Orderdatum">
              <FilterDateRange
                value={filters.orderDate}
                onChange={(value) => update("orderDate", value)}
              />
            </FilterField>
            <FilterField label="Afleverdatum">
              <FilterDateRange
                value={filters.deliveryDate}
                onChange={(value) => update("deliveryDate", value)}
              />
            </FilterField>
            <FilterField label="Orderstatus">
              <FilterChecks
                options={ORDER_STATUSES}
                value={filters.statuses}
                onChange={(value) => update("statuses", value)}
              />
            </FilterField>
            <FilterField label="Leverstatus">
              <FilterChecks
                options={DELIVERY_STATUSES}
                value={filters.deliveryStatuses}
                onChange={(value) => update("deliveryStatuses", value)}
              />
            </FilterField>
            {!isAgent && (
              <FilterField label="Agentorders">
                <FilterCheck
                  label={`Alleen te bevestigen (${toConfirmCount})`}
                  checked={filters.onlyToConfirm}
                  onChange={(value) => update("onlyToConfirm", value)}
                />
              </FilterField>
            )}
          </FilterColumn>

          <FilterColumn>
            <FilterField label="Besteld door">
              <FilterLookup
                value={filters.customer}
                onValueChange={(value) => update("customer", value)}
                options={lookupOptions.customer}
              />
            </FilterField>
            <FilterField label="Ordernummer">
              <FilterLookup
                value={filters.orderNumber}
                onValueChange={(value) => update("orderNumber", value)}
                options={lookupOptions.orderNumber}
              />
            </FilterField>
            <FilterField label="Artikel">
              <FilterLookup
                value={filters.article}
                onValueChange={(value) => update("article", value)}
                options={lookupOptions.article}
              />
            </FilterField>
            <FilterField label="Plaats">
              <FilterLookup
                value={filters.city}
                onValueChange={(value) => update("city", value)}
                options={lookupOptions.city}
              />
            </FilterField>
          </FilterColumn>
        </FilterBar>

        <DataList
          rows={filteredOrders}
          columns={columns}
          getRowKey={(order) => order.id}
          onRowClick={(order) =>
            router.push(`/verkoop/${encodeURIComponent(order.id)}`)
          }
          defaultSort={{ key: "orderNumber", direction: "desc" }}
          sortStorageKey="verkooporders"
          emptyMessage={
            loading ? "Verkooporders laden..." : "Geen verkooporders gevonden."
          }
          footerLeft={
            <>
              <ListLinkButton href="/facturen">Facturen</ListLinkButton>
              <ListLinkButton href="/warehouse/picklijsten">
                Picklijsten
              </ListLinkButton>
            </>
          }
        />
      </ListCard>
    </div>
  );
}
