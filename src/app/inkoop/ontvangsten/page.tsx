"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  DataList,
  DetailLink,
  FilterBar,
  FilterColumn,
  FilterDateRange,
  FilterField,
  FilterLookup,
  ListCard,
  ListHeader,
  ListLinkButton,
  downloadCsv,
  formatListDate,
  inDateRange,
  matchesWords,
  sumBy,
  uniqueOptions,
  useAppliedFilters,
  type DateRangeValue,
  type ListColumn,
} from "@/components/ui/exact-list";
import { purchaseTabs } from "@/components/ui/exact-list/tabs";

type PurchaseReceipt = {
  id: string;
  receiptNumber: string;
  purchaseOrderNumber: string;
  supplierName: string;
  receiptDate: string;
  packingSlipNumber: string;
  receivedBy: string;
  lines: Array<{ quantity: number }>;
};

function pieces(receipt: PurchaseReceipt) {
  return receipt.lines.reduce((total, line) => total + line.quantity, 0);
}

const EMPTY_RANGE: DateRangeValue = { from: "", to: "" };
const DEFAULT_FILTERS = {
  search: "",
  supplier: "",
  purchaseOrder: "",
  packingSlip: "",
  receiptDate: EMPTY_RANGE,
};

export default function PurchaseReceiptsPage() {
  const router = useRouter();
  const [receipts, setReceipts] = useState<PurchaseReceipt[]>([]);
  const [loading, setLoading] = useState(true);
  const filters = useAppliedFilters(DEFAULT_FILTERS);
  const f = filters.draft;

  useEffect(() => {
    async function loadReceipts() {
      const response = await fetch("/api/purchase-receipts");
      const data = await response.json();
      setReceipts(Array.isArray(data) ? data : []);
    }
    void loadReceipts().finally(() => setLoading(false));
  }, []);

  const options = useMemo(
    () => ({
      supplier: uniqueOptions(receipts.map((r) => ({ value: r.supplierName }))),
      purchaseOrder: uniqueOptions(
        receipts.map((r) => r.purchaseOrderNumber && { value: r.purchaseOrderNumber, detail: r.supplierName }),
      ),
      packingSlip: uniqueOptions(
        receipts.map((r) => r.packingSlipNumber && { value: r.packingSlipNumber }),
      ),
    }),
    [receipts],
  );

  const filtered = useMemo(() => {
    const a = filters.applied;
    return receipts.filter((r) => {
      if (
        a.search &&
        !matchesWords(
          `${r.receiptNumber} ${r.purchaseOrderNumber} ${r.supplierName} ${r.packingSlipNumber} ${r.receivedBy}`,
          a.search,
        )
      ) {
        return false;
      }
      if (a.supplier && !matchesWords(r.supplierName, a.supplier)) return false;
      if (a.purchaseOrder && !matchesWords(r.purchaseOrderNumber ?? "", a.purchaseOrder)) return false;
      if (a.packingSlip && !matchesWords(r.packingSlipNumber ?? "", a.packingSlip)) return false;
      if (!inDateRange(r.receiptDate, a.receiptDate)) return false;
      return true;
    });
  }, [receipts, filters.applied]);

  const columns: ListColumn<PurchaseReceipt>[] = [
    {
      key: "number",
      header: "Ontvangst",
      render: (r) => r.receiptNumber,
      sortValue: (r) => r.receiptNumber,
    },
    {
      key: "details",
      header: "Details",
      align: "center",
      narrow: true,
      render: (r) => <DetailLink href={`/inkoop/ontvangsten/${r.id}`} />,
    },
    {
      key: "date",
      header: "Datum",
      render: (r) => formatListDate(r.receiptDate),
      sortValue: (r) => r.receiptDate,
    },
    {
      key: "purchaseOrder",
      header: "Inkooporder",
      render: (r) => r.purchaseOrderNumber,
      sortValue: (r) => r.purchaseOrderNumber,
    },
    {
      key: "supplier",
      header: "Leverancier",
      render: (r) => r.supplierName,
      sortValue: (r) => r.supplierName,
    },
    {
      key: "packingSlip",
      header: "Pakbon",
      render: (r) => r.packingSlipNumber || "—",
      sortValue: (r) => r.packingSlipNumber,
    },
    {
      key: "receivedBy",
      header: "Ontvangen door",
      render: (r) => r.receivedBy || "—",
      sortValue: (r) => r.receivedBy,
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
      key: "pieces",
      header: "Stuks",
      align: "right",
      render: pieces,
      sortValue: pieces,
      total: (rows) => sumBy(rows, pieces),
    },
  ];

  return (
    <div>
      <ListHeader
        title="Ontvangsten"
        tabs={purchaseTabs("ontvangsten")}
        primaryAction={{ label: "Ontvangst boeken", href: "/ontvangsten" }}
        menu={[
          {
            label: "Exporteren naar CSV",
            onClick: () =>
              downloadCsv(
                "stitch-ontvangsten.csv",
                ["Ontvangst", "Datum", "Inkooporder", "Leverancier", "Pakbon", "Ontvangen door", "Regels", "Stuks"],
                filtered.map((r) => [
                  r.receiptNumber,
                  formatListDate(r.receiptDate),
                  r.purchaseOrderNumber,
                  r.supplierName,
                  r.packingSlipNumber,
                  r.receivedBy,
                  r.lines.length,
                  pieces(r),
                ]),
              ),
          },
        ]}
      />

      <ListCard>
        <FilterBar
          search={f.search}
          onSearchChange={(value) => filters.update("search", value)}
          searchPlaceholder="Ontvangst, inkooporder of leverancier"
          onApply={filters.apply}
          onReset={filters.reset}
        >
          <FilterColumn>
            <FilterField label="Ontvangstdatum">
              <FilterDateRange
                value={f.receiptDate}
                onChange={(value) => filters.update("receiptDate", value)}
              />
            </FilterField>
            <FilterField label="Pakbon">
              <FilterLookup
                value={f.packingSlip}
                onValueChange={(value) => filters.update("packingSlip", value)}
                options={options.packingSlip}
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
            <FilterField label="Inkooporder">
              <FilterLookup
                value={f.purchaseOrder}
                onValueChange={(value) => filters.update("purchaseOrder", value)}
                options={options.purchaseOrder}
              />
            </FilterField>
          </FilterColumn>
        </FilterBar>

        <DataList
          rows={filtered}
          columns={columns}
          getRowKey={(r) => r.id}
          onRowClick={(r) => router.push(`/inkoop/ontvangsten/${r.id}`)}
          defaultSort={{ key: "date", direction: "desc" }}
          emptyMessage={loading ? "Ontvangsten laden..." : "Nog geen ontvangsten geboekt."}
          footerLeft={
            <>
              <ListLinkButton href="/inkoop">Inkooporders</ListLinkButton>
              <ListLinkButton href="/warehouse/put-away">Put-away</ListLinkButton>
            </>
          }
        />
      </ListCard>
    </div>
  );
}
