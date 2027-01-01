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
  exactButton,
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
import {
  getInvoiceOutstandingAmount,
  getInvoices,
  type Invoice,
  type InvoiceStatus,
} from "@/lib/invoice-api";

const STATUSES: InvoiceStatus[] = [
  "Concept",
  "Definitief",
  "Verzonden",
  "Deels betaald",
  "Betaald",
  "Vervallen",
  "Gecrediteerd",
];

function getTone(status: InvoiceStatus): StatusTone {
  if (status === "Betaald") return "success";
  if (status === "Deels betaald") return "warning";
  if (status === "Vervallen") return "danger";
  if (status === "Definitief" || status === "Verzonden") return "info";
  return "neutral";
}

const EMPTY_RANGE: DateRangeValue = { from: "", to: "" };

const DEFAULT_FILTERS = {
  search: "",
  customer: "",
  invoiceNumber: "",
  salesOrder: "",
  city: "",
  invoiceDate: EMPTY_RANGE,
  dueDate: EMPTY_RANGE,
  statuses: STATUSES,
  openOnly: [] as string[],
  notInExact: false,
};

function notBookedInExact(invoice: Invoice) {
  return invoice.status !== "Concept" && !invoice.bookedInExactAt;
}

export default function InvoicesPage() {
  const router = useRouter();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const filters = useAppliedFilters(DEFAULT_FILTERS);
  const f = filters.draft;

  useEffect(() => {
    void getInvoices()
      .then(setInvoices)
      .finally(() => setLoading(false));
  }, []);

  const options = useMemo(
    () => ({
      customer: uniqueOptions(
        invoices.map((i) => ({ value: i.customerName, detail: i.customerNumber })),
      ),
      invoiceNumber: uniqueOptions(
        invoices.map((i) => ({ value: i.invoiceNumber, detail: i.customerName })),
      ),
      salesOrder: uniqueOptions(
        invoices.map((i) => i.salesOrderNumber && { value: i.salesOrderNumber }),
      ),
      city: uniqueOptions(invoices.map((i) => i.city && { value: i.city })),
    }),
    [invoices],
  );

  const filtered = useMemo(() => {
    const a = filters.applied;
    return invoices.filter((invoice) => {
      if (
        a.search &&
        !matchesWords(
          `${invoice.invoiceNumber} ${invoice.salesOrderNumber} ${invoice.customerName} ${invoice.customerNumber}`,
          a.search,
        )
      ) {
        return false;
      }
      if (
        a.customer &&
        !matchesWords(`${invoice.customerName} ${invoice.customerNumber}`, a.customer)
      ) {
        return false;
      }
      if (a.invoiceNumber && !matchesWords(invoice.invoiceNumber, a.invoiceNumber)) {
        return false;
      }
      if (a.salesOrder && !matchesWords(invoice.salesOrderNumber ?? "", a.salesOrder)) {
        return false;
      }
      if (a.city && !matchesWords(invoice.city ?? "", a.city)) return false;
      if (!inDateRange(invoice.invoiceDate, a.invoiceDate)) return false;
      if (!inDateRange(invoice.dueDate, a.dueDate)) return false;
      if (!a.statuses.includes(invoice.status)) return false;
      if (a.openOnly.length > 0 && getInvoiceOutstandingAmount(invoice) <= 0.005) {
        return false;
      }
      if (a.notInExact && !notBookedInExact(invoice)) return false;
      return true;
    });
  }, [invoices, filters.applied]);

  const notInExactCount = invoices.filter(notBookedInExact).length;

  // Overzicht om de facturen handmatig in Exact te boeken: één tabblad met
  // de factuurkoppen en één met alle regels.
  async function exportForExact() {
    const XLSX = await import("xlsx");
    const selection = filtered.filter((invoice) => invoice.status !== "Concept");
    const headers = selection.map((invoice) => ({
      Factuurnummer: invoice.invoiceNumber,
      Factuurdatum: invoice.invoiceDate,
      Vervaldatum: invoice.dueDate,
      Debiteurnummer: invoice.customerNumber,
      Klant: invoice.customerName,
      Land: invoice.customerCountry,
      "Btw-nummer": invoice.customerVatNumber,
      "Btw %": invoice.vatRate,
      Verkooporder: invoice.salesOrderNumber,
      Pakbon: invoice.deliveryNumber ?? "",
      "Korting": Math.round(invoice.discountAmount * 100) / 100,
      "Excl. btw": Math.round(invoice.subtotal * 100) / 100,
      Btw: Math.round(invoice.vatAmount * 100) / 100,
      "Incl. btw": Math.round(invoice.total * 100) / 100,
      Betaaltermijn: `${invoice.paymentDays} dagen`,
      "Btw-tekst": invoice.vatInvoiceText,
      "Geboekt in Exact": invoice.bookedInExactAt ? "Ja" : "Nee",
    }));
    const lines = selection.flatMap((invoice) =>
      invoice.lines.map((line) => ({
        Factuurnummer: invoice.invoiceNumber,
        Klant: invoice.customerName,
        Artikelnummer: line.productCode,
        Omschrijving: line.productName,
        Kleur: line.color,
        Maat: line.size,
        SKU: line.sku,
        Aantal: line.quantity,
        "Prijs per stuk": line.unitPrice,
        "Korting %": line.discountPercentage,
        "Regeltotaal excl. btw": Math.round(line.lineSubtotal * 100) / 100,
        "Btw %": line.vatRate,
      })),
    );
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(headers), "Facturen");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(lines), "Regels");
    XLSX.writeFile(workbook, `facturen-voor-exact-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  const columns: ListColumn<Invoice>[] = [
    {
      key: "invoiceNumber",
      header: "Factuurnummer",
      render: (i) => i.invoiceNumber,
      sortValue: (i) => i.invoiceNumber,
    },
    {
      key: "details",
      header: "Details",
      align: "center",
      narrow: true,
      render: (i) => <DetailLink href={`/facturen/${i.id}`} />,
    },
    {
      key: "invoiceDate",
      header: "Factuurdatum",
      render: (i) => formatListDate(i.invoiceDate),
      sortValue: (i) => i.invoiceDate,
    },
    {
      key: "dueDate",
      header: "Vervaldatum",
      render: (i) => formatListDate(i.dueDate),
      sortValue: (i) => i.dueDate,
    },
    {
      key: "salesOrder",
      header: "Verkooporder",
      render: (i) => i.salesOrderNumber,
      sortValue: (i) => i.salesOrderNumber,
    },
    {
      key: "customer",
      header: "Klant",
      render: (i) => (
        <>
          <span style={{ display: "inline-block", minWidth: 72, paddingRight: 8 }}>
            {i.customerNumber}
          </span>
          {i.customerName}
        </>
      ),
      sortValue: (i) => i.customerName,
    },
    {
      key: "subtotal",
      header: "Bedrag excl. btw",
      align: "right",
      render: (i) => formatAmount(i.subtotal),
      sortValue: (i) => i.subtotal,
      total: (rows) => formatAmount(sumBy(rows, (i) => i.subtotal)),
    },
    {
      key: "vat",
      header: "Btw",
      align: "right",
      render: (i) => formatAmount(i.vatAmount),
      sortValue: (i) => i.vatAmount,
      total: (rows) => formatAmount(sumBy(rows, (i) => i.vatAmount)),
    },
    {
      key: "total",
      header: "Factuurbedrag (+ btw)",
      align: "right",
      render: (i) => formatAmount(i.total),
      sortValue: (i) => i.total,
      total: (rows) => formatAmount(sumBy(rows, (i) => i.total)),
    },
    {
      key: "outstanding",
      header: "Openstaand",
      align: "right",
      render: (i) => formatAmount(getInvoiceOutstandingAmount(i)),
      sortValue: (i) => getInvoiceOutstandingAmount(i),
      total: (rows) => formatAmount(sumBy(rows, getInvoiceOutstandingAmount)),
    },
    {
      key: "status",
      header: "Status",
      render: (i) => <StatusDot label={i.status} tone={getTone(i.status)} />,
      sortValue: (i) => STATUSES.indexOf(i.status),
    },
    {
      key: "exact",
      header: "Exact",
      render: (i) =>
        i.bookedInExactAt ? (
          <StatusDot label="Geboekt" tone="success" />
        ) : i.status === "Concept" ? (
          "—"
        ) : (
          <StatusDot label="Nog boeken" tone="warning" />
        ),
      sortValue: (i) => (i.bookedInExactAt ? 2 : i.status === "Concept" ? 0 : 1),
    },
  ];

  function exportCsv() {
    downloadCsv(
      "stitch-facturen.csv",
      [
        "Factuurnummer",
        "Factuurdatum",
        "Vervaldatum",
        "Verkooporder",
        "Klantnummer",
        "Klant",
        "Bedrag excl. btw",
        "Btw",
        "Totaal",
        "Openstaand",
        "Status",
      ],
      filtered.map((i) => [
        i.invoiceNumber,
        formatListDate(i.invoiceDate),
        formatListDate(i.dueDate),
        i.salesOrderNumber,
        i.customerNumber,
        i.customerName,
        formatAmount(i.subtotal),
        formatAmount(i.vatAmount),
        formatAmount(i.total),
        formatAmount(getInvoiceOutstandingAmount(i)),
        i.status,
      ]),
    );
  }

  return (
    <div>
      <ListHeader
        title="Facturen"
        tabs={financeTabs("facturen")}
        actions={
          <button
            type="button"
            className={exactButton.outline}
            onClick={() => void exportForExact()}
          >
            Exporteren voor Exact
          </button>
        }
        primaryAction={{ label: "Nieuw", href: "/facturen/nieuw" }}
        menu={[{ label: "Exporteren naar CSV", onClick: exportCsv }]}
      />

      <ListCard>
        <FilterBar
          search={f.search}
          onSearchChange={(value) => filters.update("search", value)}
          searchPlaceholder="Factuur, order of klant"
          onApply={filters.apply}
          onReset={filters.reset}
        >
          <FilterColumn>
            <FilterField label="Factuurdatum">
              <FilterDateRange
                value={f.invoiceDate}
                onChange={(value) => filters.update("invoiceDate", value)}
              />
            </FilterField>
            <FilterField label="Vervaldatum">
              <FilterDateRange
                value={f.dueDate}
                onChange={(value) => filters.update("dueDate", value)}
              />
            </FilterField>
            <FilterField label="Factuurstatus">
              <FilterChecks
                options={STATUSES}
                value={f.statuses}
                onChange={(value) => filters.update("statuses", value)}
              />
            </FilterField>
            <FilterField label="Betaling">
              <FilterChecks
                options={["Alleen openstaand"]}
                value={f.openOnly}
                onChange={(value) => filters.update("openOnly", value)}
              />
            </FilterField>
            <FilterField label="Exact">
              <FilterCheck
                label={`Nog niet in Exact (${notInExactCount})`}
                checked={f.notInExact}
                onChange={(value) => filters.update("notInExact", value)}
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
            <FilterField label="Factuurnummer">
              <FilterLookup
                value={f.invoiceNumber}
                onValueChange={(value) => filters.update("invoiceNumber", value)}
                options={options.invoiceNumber}
              />
            </FilterField>
            <FilterField label="Verkooporder">
              <FilterLookup
                value={f.salesOrder}
                onValueChange={(value) => filters.update("salesOrder", value)}
                options={options.salesOrder}
              />
            </FilterField>
            <FilterField label="Plaats">
              <FilterLookup
                value={f.city}
                onValueChange={(value) => filters.update("city", value)}
                options={options.city}
              />
            </FilterField>
          </FilterColumn>
        </FilterBar>

        <DataList
          rows={filtered}
          columns={columns}
          getRowKey={(i) => i.id}
          onRowClick={(i) => router.push(`/facturen/${i.id}`)}
          defaultSort={{ key: "invoiceDate", direction: "desc" }}
          emptyMessage={
            loading
              ? "Facturen laden..."
              : "Geen facturen gevonden. Maak een factuur via het dashboard (Klaar om te factureren) of vanuit een verkooporder."
          }
          footerLeft={
            <>
              <ListLinkButton href="/debiteuren">Debiteuren</ListLinkButton>
              <ListLinkButton href="/creditfacturen">Creditfacturen</ListLinkButton>
            </>
          }
        />
      </ListCard>
    </div>
  );
}
