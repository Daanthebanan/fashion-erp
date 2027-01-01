"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  DataList,
  DetailLink,
  FilterBar,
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
import { salesTabs } from "@/components/ui/exact-list/tabs";
import {
  getCustomerReturns,
  type CustomerReturn,
  type ReturnStatus,
} from "@/lib/returns";

const STATUSES: ReturnStatus[] = [
  "Aangemeld",
  "Ontvangen",
  "Gecontroleerd",
  "Gecrediteerd",
  "Afgerond",
];

function getStatusTone(status: ReturnStatus): StatusTone {
  if (status === "Afgerond" || status === "Gecrediteerd") return "success";
  if (status === "Ontvangen" || status === "Gecontroleerd") return "warning";
  if (status === "Aangemeld") return "info";
  return "neutral";
}

function quantity(item: CustomerReturn) {
  return item.lines.reduce((total, line) => total + line.returnQuantity, 0);
}

const EMPTY_RANGE: DateRangeValue = { from: "", to: "" };
const DEFAULT_FILTERS = {
  search: "",
  customer: "",
  invoice: "",
  salesOrder: "",
  created: EMPTY_RANGE,
  statuses: STATUSES,
};

export default function ReturnsPage() {
  const router = useRouter();
  const [returns, setReturns] = useState<CustomerReturn[]>([]);
  const [loaded, setLoaded] = useState(false);
  const filters = useAppliedFilters(DEFAULT_FILTERS);
  const f = filters.draft;

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReturns(getCustomerReturns());
    setLoaded(true);
  }, []);

  const options = useMemo(
    () => ({
      customer: uniqueOptions(returns.map((r) => ({ value: r.customerName }))),
      invoice: uniqueOptions(returns.map((r) => r.invoiceNumber && { value: r.invoiceNumber })),
      salesOrder: uniqueOptions(
        returns.map((r) => r.salesOrderNumber && { value: r.salesOrderNumber }),
      ),
    }),
    [returns],
  );

  const filtered = useMemo(() => {
    const a = filters.applied;
    return returns.filter((item) => {
      if (
        a.search &&
        !matchesWords(
          `${item.rmaNumber} ${item.customerName} ${item.invoiceNumber} ${item.salesOrderNumber} ${item.status}`,
          a.search,
        )
      ) {
        return false;
      }
      if (a.customer && !matchesWords(item.customerName, a.customer)) return false;
      if (a.invoice && !matchesWords(item.invoiceNumber ?? "", a.invoice)) return false;
      if (a.salesOrder && !matchesWords(item.salesOrderNumber ?? "", a.salesOrder)) return false;
      if (!inDateRange(item.createdAt, a.created)) return false;
      if (!a.statuses.includes(item.status)) return false;
      return true;
    });
  }, [returns, filters.applied]);

  const columns: ListColumn<CustomerReturn>[] = [
    {
      key: "rma",
      header: "Retournummer",
      render: (r) => r.rmaNumber,
      sortValue: (r) => r.rmaNumber,
    },
    {
      key: "details",
      header: "Details",
      align: "center",
      narrow: true,
      render: (r) => <DetailLink href={`/retouren/${r.id}`} />,
    },
    {
      key: "created",
      header: "Aangemaakt",
      render: (r) => formatListDate(r.createdAt),
      sortValue: (r) => r.createdAt,
    },
    {
      key: "customer",
      header: "Klant",
      render: (r) => r.customerName,
      sortValue: (r) => r.customerName,
    },
    {
      key: "invoice",
      header: "Factuur",
      render: (r) => r.invoiceNumber || "—",
      sortValue: (r) => r.invoiceNumber,
    },
    {
      key: "salesOrder",
      header: "Verkooporder",
      render: (r) => r.salesOrderNumber || "—",
      sortValue: (r) => r.salesOrderNumber,
    },
    {
      key: "lines",
      header: "Regels",
      align: "right",
      render: (r) => r.lines.length,
      sortValue: (r) => r.lines.length,
      total: (rows) => sumBy(rows, (r) => r.lines.length),
    },
    {
      key: "quantity",
      header: "Aantal",
      align: "right",
      render: quantity,
      sortValue: quantity,
      total: (rows) => sumBy(rows, quantity),
    },
    {
      key: "status",
      header: "Status",
      render: (r) => <StatusDot label={r.status} tone={getStatusTone(r.status)} />,
      sortValue: (r) => STATUSES.indexOf(r.status),
    },
  ];

  if (!loaded) return null;

  return (
    <div>
      <ListHeader
        title="Retouren"
        tabs={salesTabs("retouren")}
        primaryAction={{ label: "Nieuw", href: "/retouren/nieuw" }}
        menu={[
          {
            label: "Exporteren naar CSV",
            onClick: () =>
              downloadCsv(
                "stitch-retouren.csv",
                ["Retournummer", "Aangemaakt", "Klant", "Factuur", "Verkooporder", "Regels", "Aantal", "Status"],
                filtered.map((r) => [
                  r.rmaNumber,
                  formatListDate(r.createdAt),
                  r.customerName,
                  r.invoiceNumber,
                  r.salesOrderNumber,
                  r.lines.length,
                  quantity(r),
                  r.status,
                ]),
              ),
          },
        ]}
      />

      <ListCard>
        <FilterBar
          search={f.search}
          onSearchChange={(value) => filters.update("search", value)}
          searchPlaceholder="Retournummer, klant, factuur of verkooporder"
          onApply={filters.apply}
          onReset={filters.reset}
        >
          <FilterColumn>
            <FilterField label="Aangemaakt">
              <FilterDateRange
                value={f.created}
                onChange={(value) => filters.update("created", value)}
              />
            </FilterField>
            <FilterField label="Status">
              <FilterChecks
                options={STATUSES}
                value={f.statuses}
                onChange={(value) => filters.update("statuses", value)}
              />
            </FilterField>
          </FilterColumn>
          <FilterColumn>
            <FilterField label="Klant">
              <FilterLookup
                value={f.customer}
                onValueChange={(value) => filters.update("customer", value)}
                options={options.customer}
              />
            </FilterField>
            <FilterField label="Factuur">
              <FilterLookup
                value={f.invoice}
                onValueChange={(value) => filters.update("invoice", value)}
                options={options.invoice}
              />
            </FilterField>
            <FilterField label="Verkooporder">
              <FilterLookup
                value={f.salesOrder}
                onValueChange={(value) => filters.update("salesOrder", value)}
                options={options.salesOrder}
              />
            </FilterField>
          </FilterColumn>
        </FilterBar>

        <DataList
          rows={filtered}
          columns={columns}
          getRowKey={(r) => r.id}
          onRowClick={(r) => router.push(`/retouren/${r.id}`)}
          defaultSort={{ key: "created", direction: "desc" }}
          emptyMessage={returns.length === 0 ? "Nog geen retouren." : "Geen retouren gevonden."}
          footerLeft={<ListLinkButton href="/creditfacturen">Creditfacturen</ListLinkButton>}
        />
      </ListCard>
    </div>
  );
}
