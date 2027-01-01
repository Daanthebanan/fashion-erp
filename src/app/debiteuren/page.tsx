"use client";

import { useEffect, useMemo, useState } from "react";
import {
  DataList,
  DetailLink,
  DetailNotice,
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
} from "@/components/ui/exact-list";
import { financeTabs } from "@/components/ui/exact-list/tabs";
import {
  getDebtorInvoices,
  sendInvoiceReminder,
  syncMockExactPayments,
} from "@/lib/debtor-management";

type DebtorRow = ReturnType<typeof getDebtorInvoices>[number];

const PAYMENT_OPTIONS = ["Openstaand", "Vervallen", "Betaald"] as const;
type PaymentOption = (typeof PAYMENT_OPTIONS)[number];

function paymentState(row: DebtorRow): PaymentOption {
  if (row.outstanding <= 0) return "Betaald";
  if (row.daysPastDue > 0) return "Vervallen";
  return "Openstaand";
}

const EMPTY_RANGE: DateRangeValue = { from: "", to: "" };
const DEFAULT_FILTERS = {
  search: "",
  customer: "",
  dueDate: EMPTY_RANGE,
  payment: ["Openstaand", "Vervallen"] as PaymentOption[],
};

export default function DebtorsPage() {
  const [rows, setRows] = useState<DebtorRow[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const filters = useAppliedFilters(DEFAULT_FILTERS);
  const f = filters.draft;

  function reload() {
    setRows(getDebtorInvoices());
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    reload();
  }, []);

  async function sendReminder(invoiceId: string) {
    try {
      const log = await sendInvoiceReminder(invoiceId);
      setMessage(`${log.level} voor ${log.invoiceNumber} is vanuit STITCH verstuurd.`);
      setError("");
      reload();
    } catch (caughtError) {
      setError(
        caughtError instanceof Error ? caughtError.message : "Versturen is niet gelukt.",
      );
      setMessage("");
    }
  }

  const customerOptions = useMemo(
    () => uniqueOptions(rows.map((r) => ({ value: r.invoice.customerName }))),
    [rows],
  );

  const filtered = useMemo(() => {
    const a = filters.applied;
    return rows.filter((row) => {
      if (
        a.search &&
        !matchesWords(
          `${row.invoice.invoiceNumber} ${row.invoice.customerName} ${row.invoice.email} ${row.exactCustomerCode}`,
          a.search,
        )
      ) {
        return false;
      }
      if (a.customer && !matchesWords(row.invoice.customerName, a.customer)) return false;
      if (!inDateRange(row.invoice.dueDate, a.dueDate)) return false;
      if (!a.payment.includes(paymentState(row))) return false;
      return true;
    });
  }, [rows, filters.applied]);

  const columns: ListColumn<DebtorRow>[] = [
    {
      key: "invoice",
      header: "Factuur",
      render: (r) => r.invoice.invoiceNumber,
      sortValue: (r) => r.invoice.invoiceNumber,
    },
    {
      key: "details",
      header: "Details",
      align: "center",
      narrow: true,
      render: (r) => <DetailLink href={`/facturen/${r.invoice.id}`} />,
    },
    {
      key: "customer",
      header: "Klant",
      render: (r) => (
        <>
          {r.invoice.customerName}
          {r.invoice.email ? (
            <span style={{ color: "var(--text-muted)", marginLeft: 8 }}>
              {r.invoice.email}
            </span>
          ) : null}
        </>
      ),
      sortValue: (r) => r.invoice.customerName,
    },
    {
      key: "dueDate",
      header: "Vervaldatum",
      render: (r) => formatListDate(r.invoice.dueDate),
      sortValue: (r) => r.invoice.dueDate,
    },
    {
      key: "daysPastDue",
      header: "Dagen vervallen",
      align: "right",
      render: (r) =>
        r.daysPastDue > 0 ? (
          <span style={{ color: "var(--danger)" }}>{r.daysPastDue}</span>
        ) : (
          ""
        ),
      sortValue: (r) => r.daysPastDue,
    },
    {
      key: "total",
      header: "Factuurbedrag",
      align: "right",
      render: (r) => formatAmount(r.invoice.total),
      sortValue: (r) => r.invoice.total,
      total: (list) => formatAmount(sumBy(list, (r) => r.invoice.total)),
    },
    {
      key: "outstanding",
      header: "Openstaand",
      align: "right",
      render: (r) => formatAmount(r.outstanding),
      sortValue: (r) => r.outstanding,
      total: (list) => formatAmount(sumBy(list, (r) => r.outstanding)),
    },
    {
      key: "exact",
      header: "Exact-klant",
      render: (r) => r.exactCustomerCode || "—",
      sortValue: (r) => r.exactCustomerCode,
    },
    {
      key: "status",
      header: "Status",
      render: (r) => {
        const state = paymentState(r);
        return (
          <StatusDot
            label={
              <>
                {state === "Betaald" ? "Betaald" : r.suggestedReminder === "Geen" ? state : r.suggestedReminder}
                {r.latestReminder ? (
                  <span style={{ color: "var(--text-muted)", marginLeft: 6 }}>
                    (laatst: {r.latestReminder.level})
                  </span>
                ) : null}
              </>
            }
            tone={state === "Betaald" ? "success" : state === "Vervallen" ? "danger" : "neutral"}
          />
        );
      },
      sortValue: (r) => PAYMENT_OPTIONS.indexOf(paymentState(r)),
    },
    {
      key: "action",
      header: "",
      align: "right",
      render: (r) =>
        r.outstanding > 0 && r.suggestedReminder !== "Geen" ? (
          <button
            type="button"
            className={exactButton.outline}
            style={{ minHeight: 22, padding: "0 8px", fontSize: 11 }}
            onClick={(event) => {
              event.stopPropagation();
              void sendReminder(r.invoice.id);
            }}
          >
            {r.suggestedReminder}
          </button>
        ) : null,
    },
  ];

  return (
    <div>
      <ListHeader
        title="Debiteuren"
        tabs={financeTabs("debiteuren")}
        actions={
          <button
            type="button"
            className={exactButton.outline}
            onClick={() => {
              syncMockExactPayments();
              reload();
              setMessage("Mock-betaalstatus vanuit Exact is verwerkt.");
            }}
          >
            Betaalstatus ophalen
          </button>
        }
        menu={[
          {
            label: "Exporteren naar CSV",
            onClick: () =>
              downloadCsv(
                "stitch-debiteuren.csv",
                ["Factuur", "Klant", "Vervaldatum", "Dagen vervallen", "Factuurbedrag", "Openstaand", "Exact-klant"],
                filtered.map((r) => [
                  r.invoice.invoiceNumber,
                  r.invoice.customerName,
                  formatListDate(r.invoice.dueDate),
                  r.daysPastDue,
                  formatAmount(r.invoice.total),
                  formatAmount(r.outstanding),
                  r.exactCustomerCode,
                ]),
              ),
          },
        ]}
      />

      {message && <DetailNotice tone="success">{message}</DetailNotice>}
      {error && <DetailNotice tone="danger">{error}</DetailNotice>}

      <ListCard>
        <FilterBar
          search={f.search}
          onSearchChange={(value) => filters.update("search", value)}
          searchPlaceholder="Factuur, klant of e-mail"
          onApply={filters.apply}
          onReset={filters.reset}
        >
          <FilterColumn>
            <FilterField label="Vervaldatum">
              <FilterDateRange
                value={f.dueDate}
                onChange={(value) => filters.update("dueDate", value)}
              />
            </FilterField>
            <FilterField label="Betaalstatus">
              <FilterChecks
                options={PAYMENT_OPTIONS}
                value={f.payment}
                onChange={(value) => filters.update("payment", value)}
              />
            </FilterField>
          </FilterColumn>
          <FilterColumn>
            <FilterField label="Klant">
              <FilterLookup
                value={f.customer}
                onValueChange={(value) => filters.update("customer", value)}
                options={customerOptions}
              />
            </FilterField>
          </FilterColumn>
        </FilterBar>

        <DataList
          rows={filtered}
          columns={columns}
          getRowKey={(r) => r.invoice.id}
          defaultSort={{ key: "dueDate", direction: "asc" }}
          emptyMessage="Geen openstaande posten gevonden."
          footerLeft={<ListLinkButton href="/facturen">Facturen</ListLinkButton>}
        />
      </ListCard>
    </div>
  );
}
