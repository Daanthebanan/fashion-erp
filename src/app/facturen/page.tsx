"use client";

import Link from "next/link";
import {
  useEffect,
  useMemo,
  useState,
} from "react";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  getInvoiceOutstandingAmount,
  getInvoices,
  type Invoice,
  type InvoiceStatus,
} from "@/lib/invoice-api";

type StatusTone =
  | "success"
  | "warning"
  | "danger"
  | "info"
  | "neutral";

function getTone(
  status: InvoiceStatus,
): StatusTone {
  if (status === "Betaald") {
    return "success";
  }

  if (status === "Deels betaald") {
    return "warning";
  }

  if (status === "Vervallen") {
    return "danger";
  }

  if (
    status === "Definitief" ||
    status === "Verzonden"
  ) {
    return "info";
  }

  return "neutral";
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("nl-NL", {
    style: "currency",
    currency: "EUR",
  }).format(value);
}

function formatDate(value: string) {
  if (!value) {
    return "—";
  }

  const date = new Date(`${value}T12:00:00`);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return new Intl.DateTimeFormat("nl-NL").format(
    date,
  );
}

export default function InvoicesPage() {
  const [invoices, setInvoices] = useState<
    Invoice[]
  >([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState(
    "Alle statussen",
  );
  const [onlyNotInExact, setOnlyNotInExact] = useState(false);

  useEffect(() => {
    async function loadInvoices() {
      const data = await getInvoices();
      setInvoices(data);
    }

    loadInvoices();
  }, []);

  const filteredInvoices = useMemo(() => {
    const query = search.trim().toLowerCase();

    return invoices.filter((invoice) => {
      const matchesSearch =
        !query ||
        invoice.invoiceNumber
          .toLowerCase()
          .includes(query) ||
        invoice.salesOrderNumber
          .toLowerCase()
          .includes(query) ||
        invoice.customerName
          .toLowerCase()
          .includes(query);

      const matchesStatus =
        status === "Alle statussen" ||
        invoice.status === status;

      const matchesExact =
        !onlyNotInExact ||
        (invoice.status !== "Concept" && !invoice.bookedInExactAt);
      return matchesSearch && matchesStatus && matchesExact;
    });
  }, [invoices, search, status, onlyNotInExact]);

  const notInExact = invoices.filter(
    (invoice) => invoice.status !== "Concept" && !invoice.bookedInExactAt,
  );

  // Overzicht om de facturen handmatig in Exact te boeken: één tabblad met
  // de factuurkoppen en één met alle regels.
  async function exportForExact() {
    const XLSX = await import("xlsx");
    const selection = filteredInvoices.filter((invoice) => invoice.status !== "Concept");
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

  const totalOutstanding = invoices.reduce(
    (total, invoice) =>
      total +
      getInvoiceOutstandingAmount(invoice),
    0,
  );

  const overdueInvoices = invoices.filter(
    (invoice) => invoice.status === "Vervallen",
  );

  const paidInvoices = invoices.filter(
    (invoice) => invoice.status === "Betaald",
  );

  return (
    <div>
      <PageHeader
        eyebrow="Financieel"
        title="Facturen"
        description="Maak en verstuur verkoopfacturen vanuit Stitch. Boek ze daarna handmatig in Exact."
        action={
          <div className="button-group">
          <button
            type="button"
            className="button button-secondary"
            onClick={() => void exportForExact()}
          >
            Exporteren voor Exact
          </button>
          <Link
            href="/facturen/nieuw"
            className="button button-primary"
          >
            <span className="button-plus">+</span>
            Nieuwe factuur
          </Link>
          </div>
        }
      />

      <section className="article-summary-grid">
        <article className="metric-card">
          <div className="metric-label">
            Openstaand
          </div>

          <div className="metric-value">
            {formatCurrency(totalOutstanding)}
          </div>

          <div className="metric-detail">
            nog te ontvangen
          </div>
        </article>

        <article className="metric-card">
          <div className="metric-label">
            Vervallen facturen
          </div>

          <div className="metric-value">
            {overdueInvoices.length}
          </div>

          <div className="metric-detail">
            betaaltermijn verstreken
          </div>
        </article>

        <article className="metric-card">
          <div className="metric-label">
            Betaalde facturen
          </div>

          <div className="metric-value">
            {paidInvoices.length}
          </div>

          <div className="metric-detail">
            volledig voldaan
          </div>
        </article>
      </section>

      <section className="content-card">
        <div className="content-card-toolbar article-toolbar">
          <div className="table-search">
            <span>⌕</span>

            <input
              type="search"
              value={search}
              onChange={(event) =>
                setSearch(event.target.value)
              }
              placeholder="Zoek op factuur, order of klant..."
            />
          </div>

          <div className="article-filters">
            <select
              className="article-filter-select"
              value={status}
              onChange={(event) =>
                setStatus(event.target.value)
              }
            >
              <option>Alle statussen</option>
              <option>Concept</option>
              <option>Definitief</option>
              <option>Verzonden</option>
              <option>Deels betaald</option>
              <option>Betaald</option>
              <option>Vervallen</option>
              <option>Gecrediteerd</option>
            </select>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={onlyNotInExact}
                onChange={(event) => setOnlyNotInExact(event.target.checked)}
              />
              Nog niet in Exact ({notInExact.length})
            </label>
          </div>
        </div>

        <div className="table-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th>Factuurnummer</th>
                <th>Klant</th>
                <th>Verkooporder</th>
                <th>Factuurdatum</th>
                <th>Vervaldatum</th>
                <th className="table-number">
                  Totaal
                </th>
                <th className="table-number">
                  Openstaand
                </th>
                <th>Status</th>
                <th>Exact</th>
              </tr>
            </thead>

            <tbody>
              {filteredInvoices.map((invoice) => (
                <tr key={invoice.id}>
                  <td>
                    <Link
                      href={`/facturen/${invoice.id}`}
                      className="table-link"
                    >
                      {invoice.invoiceNumber}
                    </Link>
                  </td>

                  <td className="table-primary">
                    {invoice.customerName}
                  </td>

                  <td>{invoice.salesOrderNumber}</td>

                  <td>
                    {formatDate(invoice.invoiceDate)}
                  </td>

                  <td>
                    {formatDate(invoice.dueDate)}
                  </td>

                  <td className="table-number table-primary">
                    {formatCurrency(invoice.total)}
                  </td>

                  <td className="table-number">
                    {formatCurrency(
                      getInvoiceOutstandingAmount(
                        invoice,
                      ),
                    )}
                  </td>

                  <td>
                    <StatusBadge
                      label={invoice.status}
                      tone={getTone(invoice.status)}
                    />
                  </td>

                  <td>
                    {invoice.bookedInExactAt
                      ? "✓ Geboekt"
                      : invoice.status === "Concept"
                        ? "—"
                        : "Nog boeken"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {filteredInvoices.length === 0 && (
          <div className="article-empty-state">
            <h2>Geen facturen gevonden</h2>

            <p>
              Maak een factuur via het dashboard (Klaar om te
              factureren) of vanuit een verkooporder.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
