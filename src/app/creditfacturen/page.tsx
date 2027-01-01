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
import { financeTabs } from "@/components/ui/exact-list/tabs";
import { getCreditNotes, type CreditNote } from "@/lib/returns";

const STATUSES: CreditNote["status"][] = ["Concept", "Definitief", "Geëxporteerd"];
const EXACT_STATUSES: CreditNote["exactExportStatus"][] = [
  "Niet geëxporteerd",
  "In wachtrij",
  "Geëxporteerd",
  "Fout",
  "Geblokkeerd",
];

function exactTone(status: CreditNote["exactExportStatus"]): StatusTone {
  if (status === "Geëxporteerd") return "success";
  if (status === "In wachtrij") return "info";
  if (status === "Fout" || status === "Geblokkeerd") return "danger";
  return "neutral";
}

const EMPTY_RANGE: DateRangeValue = { from: "", to: "" };
const DEFAULT_FILTERS = {
  search: "",
  customer: "",
  invoice: "",
  creditDate: EMPTY_RANGE,
  statuses: STATUSES,
  exactStatuses: EXACT_STATUSES,
};

export default function CreditNotesPage() {
  const router = useRouter();
  const [notes, setNotes] = useState<CreditNote[]>([]);
  const filters = useAppliedFilters(DEFAULT_FILTERS);
  const f = filters.draft;

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNotes(getCreditNotes());
  }, []);

  const options = useMemo(
    () => ({
      customer: uniqueOptions(notes.map((n) => ({ value: n.customerName }))),
      invoice: uniqueOptions(
        notes.map((n) => n.originalInvoiceNumber && { value: n.originalInvoiceNumber }),
      ),
    }),
    [notes],
  );

  const filtered = useMemo(() => {
    const a = filters.applied;
    return notes.filter((n) => {
      if (
        a.search &&
        !matchesWords(
          `${n.creditNumber} ${n.customerName} ${n.originalInvoiceNumber} ${n.rmaNumber}`,
          a.search,
        )
      ) {
        return false;
      }
      if (a.customer && !matchesWords(n.customerName, a.customer)) return false;
      if (a.invoice && !matchesWords(n.originalInvoiceNumber ?? "", a.invoice)) return false;
      if (!inDateRange(n.creditDate, a.creditDate)) return false;
      if (!a.statuses.includes(n.status)) return false;
      if (!a.exactStatuses.includes(n.exactExportStatus)) return false;
      return true;
    });
  }, [notes, filters.applied]);

  const columns: ListColumn<CreditNote>[] = [
    {
      key: "creditNumber",
      header: "Creditnummer",
      render: (n) => n.creditNumber,
      sortValue: (n) => n.creditNumber,
    },
    {
      key: "details",
      header: "Details",
      align: "center",
      narrow: true,
      render: (n) => <DetailLink href={`/creditfacturen/${n.id}`} />,
    },
    {
      key: "creditDate",
      header: "Creditdatum",
      render: (n) => formatListDate(n.creditDate),
      sortValue: (n) => n.creditDate,
    },
    {
      key: "customer",
      header: "Klant",
      render: (n) => n.customerName,
      sortValue: (n) => n.customerName,
    },
    {
      key: "invoice",
      header: "Originele factuur",
      render: (n) => n.originalInvoiceNumber,
      sortValue: (n) => n.originalInvoiceNumber,
    },
    { key: "rma", header: "RMA", render: (n) => n.rmaNumber, sortValue: (n) => n.rmaNumber },
    {
      key: "subtotal",
      header: "Bedrag excl. btw",
      align: "right",
      render: (n) => formatAmount(n.subtotal),
      sortValue: (n) => n.subtotal,
      total: (rows) => formatAmount(sumBy(rows, (n) => n.subtotal)),
    },
    {
      key: "total",
      header: "Bedrag (+ btw)",
      align: "right",
      render: (n) => formatAmount(n.total),
      sortValue: (n) => n.total,
      total: (rows) => formatAmount(sumBy(rows, (n) => n.total)),
    },
    {
      key: "status",
      header: "Status",
      render: (n) => (
        <StatusDot
          label={n.status}
          tone={n.status === "Concept" ? "neutral" : n.status === "Definitief" ? "info" : "success"}
        />
      ),
      sortValue: (n) => STATUSES.indexOf(n.status),
    },
    {
      key: "exact",
      header: "Exact",
      render: (n) => (
        <StatusDot label={n.exactExportStatus} tone={exactTone(n.exactExportStatus)} />
      ),
      sortValue: (n) => n.exactExportStatus,
    },
  ];

  return (
    <div>
      <ListHeader
        title="Creditfacturen"
        tabs={financeTabs("creditfacturen")}
        menu={[
          {
            label: "Exporteren naar CSV",
            onClick: () =>
              downloadCsv(
                "stitch-creditfacturen.csv",
                ["Creditnummer", "Creditdatum", "Klant", "Originele factuur", "RMA", "Excl. btw", "Totaal", "Status", "Exact"],
                filtered.map((n) => [
                  n.creditNumber,
                  formatListDate(n.creditDate),
                  n.customerName,
                  n.originalInvoiceNumber,
                  n.rmaNumber,
                  formatAmount(n.subtotal),
                  formatAmount(n.total),
                  n.status,
                  n.exactExportStatus,
                ]),
              ),
          },
        ]}
      />

      <ListCard>
        <FilterBar
          search={f.search}
          onSearchChange={(value) => filters.update("search", value)}
          searchPlaceholder="Creditnummer, klant, factuur of RMA"
          onApply={filters.apply}
          onReset={filters.reset}
        >
          <FilterColumn>
            <FilterField label="Creditdatum">
              <FilterDateRange
                value={f.creditDate}
                onChange={(value) => filters.update("creditDate", value)}
              />
            </FilterField>
            <FilterField label="Status">
              <FilterChecks
                options={STATUSES}
                value={f.statuses}
                onChange={(value) => filters.update("statuses", value)}
              />
            </FilterField>
            <FilterField label="Exact">
              <FilterChecks
                options={EXACT_STATUSES}
                value={f.exactStatuses}
                onChange={(value) => filters.update("exactStatuses", value)}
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
            <FilterField label="Originele factuur">
              <FilterLookup
                value={f.invoice}
                onValueChange={(value) => filters.update("invoice", value)}
                options={options.invoice}
              />
            </FilterField>
          </FilterColumn>
        </FilterBar>

        <DataList
          rows={filtered}
          columns={columns}
          getRowKey={(n) => n.id}
          onRowClick={(n) => router.push(`/creditfacturen/${n.id}`)}
          defaultSort={{ key: "creditDate", direction: "desc" }}
          emptyMessage="Nog geen creditfacturen."
          footerLeft={<ListLinkButton href="/retouren">Retouren</ListLinkButton>}
        />
      </ListCard>
    </div>
  );
}
