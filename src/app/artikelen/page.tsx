"use client";

import { useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ArticlePropertiesDrawer } from "@/components/articles/article-properties-drawer";
import {
  ArticlesBulkDrawer,
  type ArticlesBulkChanges,
} from "@/components/articles/articles-bulk-drawer";
import {
  ArticlesGridToolbar,
  type ArticleColumnKey,
  type ArticleSortKey,
  type SortDirection,
} from "@/components/articles/articles-grid-toolbar";
import { BulkActionToolbar } from "@/components/articles/bulk-action-toolbar";
import {
  DataList,
  DetailLink,
  DetailNotice,
  FilterBar,
  FilterChecks,
  FilterColumn,
  FilterField,
  FilterLookup,
  FilterSelect,
  ListCard,
  ListHeader,
  ListLinkButton,
  StatusDot,
  downloadCsv,
  formatAmount,
  matchesWords,
  sumBy,
  uniqueOptions,
  type ListColumn,
} from "@/components/ui/exact-list";
import { productTabs } from "@/components/ui/exact-list/tabs";
import {
  deleteProduct,
  fetchProducts,
  getProductStock,
  getVariantKey,
  setProductStatus,
  updateProduct,
  type Product,
  type ProductInput,
  type ProductStatus,
} from "@/lib/articles";
import { getArticleHistoryCheck } from "@/lib/article-history";
import { getCollections, subscribeToMasterData } from "@/lib/master-data";

type StatusTone =
  | "success"
  | "warning"
  | "danger"
  | "info"
  | "neutral";

const STOCK_OPTIONS = ["Op voorraad", "Lage voorraad", "Geen voorraad"] as const;
type StockOption = (typeof STOCK_OPTIONS)[number];

const defaultVisibleColumns: ArticleColumnKey[] = [
  "code",
  "name",
  "collection",
  "garmentType",
  "material",
  "fit",
  "stock",
  "wholesalePrice",
  "status",
];

function getStatusTone(
  status: ProductStatus,
): StatusTone {
  if (status === "Actief") {
    return "success";
  }

  if (status === "Concept") {
    return "info";
  }

  return "neutral";
}

function productToInput(
  product: Product,
): ProductInput {
  return {
    code: product.code,
    name: product.name,
    collection: product.collection,
    category: product.category,
    supplier: product.supplier,
    supplierId: product.supplierId,
    supplierProductCode:
      product.supplierProductCode,
    status: product.status,
    vatCode: product.vatCode,
    brand: product.brand,
    material: product.material,
    garmentType: product.garmentType,
    fit: product.fit,
    colorFamily: product.colorFamily,
    seasonType: product.seasonType,
    countryOfOrigin: product.countryOfOrigin,
    description: product.description,
    purchasePrice: product.purchasePrice,
    wholesalePrice: product.wholesalePrice,
    shippingCosts: product.shippingCosts,
    otherCosts: product.otherCosts,
    totalCost: product.totalCost,
    brandMarkup: product.brandMarkup,
    recommendedRetailPrice:
      product.recommendedRetailPrice,
    retailerMarkup: product.retailerMarkup,
    colors: [...product.colors],
    sizes: [...product.sizes],
    stockByVariant: Object.fromEntries(
      product.variants.map((variant) => [
        getVariantKey(
          variant.color,
          variant.size,
        ),
        variant.physicalStock,
      ]),
    ),
  };
}

function getSortValue(
  product: Product,
  sortKey: ArticleSortKey,
): string | number {
  if (sortKey === "stock") {
    return getProductStock(product);
  }

  if (sortKey === "wholesalePrice") {
    return product.wholesalePrice;
  }

  if (sortKey === "garmentType") {
    return (
      product.garmentType ||
      product.category ||
      ""
    );
  }

  return String(product[sortKey] ?? "");
}

export default function ArtikelenPage() {
  const router = useRouter();
  const [products, setProducts] = useState<
    Product[]
  >([]);
  const [isLoaded, setIsLoaded] =
    useState(false);
  const [search, setSearch] = useState("");
  const [collection, setCollection] =
    useState("Alle collecties");
  const [status, setStatus] =
    useState("Actief");
  const [supplierFilter, setSupplierFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [materialFilter, setMaterialFilter] = useState("");
  const [stockFilter, setStockFilter] = useState<StockOption[]>([]);
  // Filters gelden pas na "Toepassen".
  const [applied, setApplied] = useState({
    search: "",
    collection: "Alle collecties",
    status: "Actief",
    supplier: "",
    type: "",
    material: "",
    stock: [] as StockOption[],
  });
  const [message, setMessage] =
    useState("");
  const [error, setError] = useState("");
  const [selectedIds, setSelectedIds] =
    useState<string[]>([]);
  const [
    propertiesProduct,
    setPropertiesProduct,
  ] = useState<Product | null>(null);
  const [bulkDrawerOpen, setBulkDrawerOpen] =
    useState(false);
  const [sortKey, setSortKey] =
    useState<ArticleSortKey>("code");
  const [sortDirection, setSortDirection] =
    useState<SortDirection>("ascending");
  const [
    visibleColumns,
    setVisibleColumns,
  ] = useState<ArticleColumnKey[]>(
    defaultVisibleColumns,
  );

  const selectAllRef =
    useRef<HTMLInputElement>(null);

  async function reload() {
    try {
      setError("");
      setProducts(await fetchProducts());
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Artikelen laden is mislukt.",
      );
    } finally {
      setIsLoaded(true);
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();

    const unsubscribe = subscribeToMasterData(() => {
      void reload();
    });

    return unsubscribe;
  }, []);

  const collections = useMemo(
    () => [
      "Alle collecties",
      ...new Set(
        products
          .map((product) => product.collection)
          .filter(Boolean),
      ),
    ],
    [products],
  );

  // Ook collecties zonder artikelen (bijv. een net aangemaakte HS27)
  // moeten kiesbaar zijn bij bulkbewerken.
  const bulkCollections = useMemo(
    () => [
      ...new Set([
        ...getCollections()
          .filter((item) => item.status !== "Gearchiveerd")
          .map((item) => item.code),
        ...collections.filter(
          (item) => item !== "Alle collecties",
        ),
      ]),
    ],
    [collections],
  );

  const lookupOptions = useMemo(
    () => ({
      supplier: uniqueOptions(products.map((p) => p.supplier && { value: p.supplier })),
      type: uniqueOptions(
        products.map((p) => {
          const type = p.garmentType || p.category;
          return type && { value: type };
        }),
      ),
      material: uniqueOptions(products.map((p) => p.material && { value: p.material })),
    }),
    [products],
  );

  const filteredProducts = useMemo(() => {
    const a = applied;
    return products.filter((product) => {
      if (
        a.search &&
        !matchesWords(
          [
            product.name,
            product.code,
            product.supplier,
            product.supplierProductCode,
            product.category,
            product.garmentType,
            product.material,
            product.fit,
            product.colorFamily,
          ].join(" "),
          a.search,
        )
      ) {
        return false;
      }
      if (a.collection !== "Alle collecties" && product.collection !== a.collection) {
        return false;
      }
      if (a.status !== "Alle statussen" && product.status !== a.status) return false;
      if (a.supplier && !matchesWords(product.supplier ?? "", a.supplier)) return false;
      if (
        a.type &&
        !matchesWords(`${product.garmentType ?? ""} ${product.category ?? ""}`, a.type)
      ) {
        return false;
      }
      if (a.material && !matchesWords(product.material ?? "", a.material)) return false;
      if (a.stock.length > 0) {
        const stock = getProductStock(product);
        const matchesStock = a.stock.some((option) =>
          option === "Op voorraad"
            ? stock > 10
            : option === "Lage voorraad"
              ? stock > 0 && stock <= 10
              : stock <= 0,
        );
        if (!matchesStock) return false;
      }
      return true;
    });
  }, [products, applied]);

  const sortedProducts = useMemo(() => {
    return [...filteredProducts].sort(
      (leftProduct, rightProduct) => {
        const leftValue = getSortValue(
          leftProduct,
          sortKey,
        );
        const rightValue = getSortValue(
          rightProduct,
          sortKey,
        );

        let comparison = 0;

        if (
          typeof leftValue === "number" &&
          typeof rightValue === "number"
        ) {
          comparison = leftValue - rightValue;
        } else {
          comparison = String(
            leftValue,
          ).localeCompare(
            String(rightValue),
            "nl-NL",
            {
              numeric: true,
              sensitivity: "base",
            },
          );
        }

        return sortDirection === "ascending"
          ? comparison
          : comparison * -1;
      },
    );
  }, [
    filteredProducts,
    sortKey,
    sortDirection,
  ]);

  const visibleProductIds = useMemo(
    () =>
      sortedProducts.map(
        (product) => product.id,
      ),
    [sortedProducts],
  );

  const selectedProducts = useMemo(
    () =>
      products.filter((product) =>
        selectedIds.includes(product.id),
      ),
    [products, selectedIds],
  );

  const visibleSelectedCount =
    visibleProductIds.filter((id) =>
      selectedIds.includes(id),
    ).length;

  const allVisibleSelected =
    visibleProductIds.length > 0 &&
    visibleSelectedCount ===
      visibleProductIds.length;

  const someVisibleSelected =
    visibleSelectedCount > 0 &&
    !allVisibleSelected;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate =
        someVisibleSelected;
    }
  }, [someVisibleSelected]);

  function isColumnVisible(
    column: ArticleColumnKey,
  ) {
    return visibleColumns.includes(column);
  }

  async function archiveSelectedProducts() {
    try {
      setMessage("");
      setError("");

      await Promise.all(
        selectedProducts.map((product) =>
          setProductStatus(
            product.id,
            "Inactief",
          ),
        ),
      );

      await reload();
      setSelectedIds([]);
      setMessage(
        "Geselecteerde artikelen gearchiveerd.",
      );
    } catch (archiveError) {
      setError(
        archiveError instanceof Error
          ? archiveError.message
          : "Artikelen archiveren is mislukt.",
      );
    }
  }

  async function saveBulkChanges(
    changes: ArticlesBulkChanges,
  ) {
    if (selectedProducts.length === 0) {
      setBulkDrawerOpen(false);
      return;
    }

    try {
      setMessage("");
      setError("");

      await Promise.all(
        selectedProducts.map((product) => {
          const input = productToInput(product);

          return updateProduct(product.id, {
            ...input,
            ...changes,
          });
        }),
      );

      await reload();
      setBulkDrawerOpen(false);
      setSelectedIds([]);
      setMessage(
        `${selectedProducts.length} artikel(en) bijgewerkt.`,
      );
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Bulk wijzigen is mislukt.",
      );
    }
  }

  async function deleteSelectedProducts() {
    const blocked = selectedProducts.filter(
      (product) =>
        !getArticleHistoryCheck(product.id)
          .canDelete,
    );

    const deletable =
      selectedProducts.filter(
        (product) =>
          getArticleHistoryCheck(product.id)
            .canDelete,
      );

    if (deletable.length === 0) {
      setMessage("");
      setError(
        "Geen van de geselecteerde artikelen kan definitief worden verwijderd, omdat ze al in documenten zijn gebruikt.",
      );
      return;
    }

    const confirmed = window.confirm(
      `${deletable.length} artikel(en) definitief verwijderen? Dit kan niet ongedaan worden gemaakt.${
        blocked.length
          ? `\n\n${blocked.length} gebruikt(e) artikel(en) worden overgeslagen.`
          : ""
      }`,
    );

    if (!confirmed) {
      return;
    }

    try {
      setMessage("");
      setError("");

      await Promise.all(
        deletable.map((product) =>
          deleteProduct(product.id),
        ),
      );

      await reload();
      setSelectedIds([]);

      setError(
        blocked.length
          ? `${blocked.length} gebruikt(e) artikel(en) konden niet worden verwijderd.`
          : "",
      );

      setMessage(
        `${deletable.length} artikel(en) definitief verwijderd.`,
      );
    } catch (deleteError) {
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : "Artikelen verwijderen is mislukt.",
      );
    }
  }

  function exportSelectedProducts() {
    const rows = selectedProducts.map(
      (product) => [
        product.code,
        product.name,
        product.collection,
        product.brand,
        product.wholesalePrice,
        product.status,
      ],
    );

    const csv = [
      [
        "Artikelcode",
        "Artikel",
        "Collectie",
        "Merk",
        "Wholesaleprijs",
        "Status",
      ],
      ...rows,
    ]
      .map((row) =>
        row
          .map(
            (value) =>
              `"${String(value).replace(
                /"/g,
                '""',
              )}"`,
          )
          .join(","),
      )
      .join("\n");

    const blob = new Blob(
      [`\uFEFF${csv}`],
      {
        type: "text/csv;charset=utf-8",
      },
    );

    const url =
      URL.createObjectURL(blob);
    const anchor =
      document.createElement("a");

    anchor.href = url;
    anchor.download =
      "stitch-artikelen.csv";
    anchor.click();

    URL.revokeObjectURL(url);
  }

  function applyFilters() {
    setApplied({
      search,
      collection,
      status,
      supplier: supplierFilter,
      type: typeFilter,
      material: materialFilter,
      stock: stockFilter,
    });
  }

  function resetFilters() {
    setSearch("");
    setCollection("Alle collecties");
    setStatus("Actief");
    setSupplierFilter("");
    setTypeFilter("");
    setMaterialFilter("");
    setStockFilter([]);
    setApplied({
      search: "",
      collection: "Alle collecties",
      status: "Actief",
      supplier: "",
      type: "",
      material: "",
      stock: [],
    });
  }

  function exportProductsCsv(rows: Product[]) {
    downloadCsv(
      "stitch-artikelen.csv",
      ["Artikelcode", "Artikel", "Collectie", "Type", "Materiaal", "Pasvorm", "Maten", "Voorraad", "Wholesaleprijs", "Status"],
      rows.map((product) => [
        product.code,
        product.name,
        product.collection,
        product.garmentType || product.category,
        product.material,
        product.fit,
        product.sizes.join(" "),
        getProductStock(product),
        formatAmount(product.wholesalePrice),
        product.status === "Inactief" ? "Gearchiveerd" : product.status,
      ]),
    );
  }

  const allColumns: (ListColumn<Product> & { columnKey?: ArticleColumnKey })[] = [
    {
      key: "code",
      columnKey: "code",
      header: "Code",
      render: (p) => p.code,
      sortValue: (p) => p.code,
    },
    {
      key: "details",
      header: "Details",
      align: "center",
      narrow: true,
      render: (p) => (
        <DetailLink label="Eigenschappen" onClick={() => setPropertiesProduct(p)} />
      ),
    },
    {
      key: "name",
      columnKey: "name",
      header: "Omschrijving",
      render: (p) => (
        <>
          {p.name}
          {p.supplierProductCode ? (
            <span style={{ color: "var(--text-muted)", marginLeft: 8 }}>
              {p.supplierProductCode}
            </span>
          ) : null}
        </>
      ),
      sortValue: (p) => p.name,
    },
    {
      key: "sizes",
      header: "Maten",
      render: (p) => p.sizes.join(" · ") || "—",
    },
    {
      key: "collection",
      columnKey: "collection",
      header: "Collectie",
      render: (p) => p.collection || "—",
      sortValue: (p) => p.collection,
    },
    {
      key: "garmentType",
      columnKey: "garmentType",
      header: "Type",
      render: (p) => p.garmentType || p.category || "—",
      sortValue: (p) => p.garmentType || p.category || "",
    },
    {
      key: "material",
      columnKey: "material",
      header: "Materiaal",
      render: (p) => p.material || "—",
      sortValue: (p) => p.material,
    },
    {
      key: "fit",
      columnKey: "fit",
      header: "Pasvorm",
      render: (p) => p.fit || "—",
      sortValue: (p) => p.fit,
    },
    {
      key: "stock",
      columnKey: "stock",
      header: "Voorraad",
      align: "right",
      render: (p) => {
        const stock = getProductStock(p);
        return (
          <span style={stock <= 10 ? { color: "var(--warning)", fontWeight: 600 } : undefined}>
            {stock}
          </span>
        );
      },
      sortValue: (p) => getProductStock(p),
      total: (rows) => sumBy(rows, getProductStock),
    },
    {
      key: "wholesalePrice",
      columnKey: "wholesalePrice",
      header: "Verkoopprijs",
      align: "right",
      render: (p) => formatAmount(p.wholesalePrice),
      sortValue: (p) => p.wholesalePrice,
    },
    {
      key: "status",
      columnKey: "status",
      header: "Status",
      render: (p) => (
        <StatusDot
          label={p.status === "Inactief" ? "Gearchiveerd" : p.status}
          tone={getStatusTone(p.status)}
        />
      ),
      sortValue: (p) => p.status,
    },
  ];

  const articleColumns = allColumns.filter(
    (column) => !column.columnKey || isColumnVisible(column.columnKey),
  );

  async function archiveProduct(
    product: Product,
  ) {
    try {
      setMessage("");
      setError("");

      await setProductStatus(
        product.id,
        product.status === "Inactief"
          ? "Actief"
          : "Inactief",
      );

      await reload();

      setMessage(
        product.status === "Inactief"
          ? "Artikel opnieuw geactiveerd."
          : "Artikel gearchiveerd.",
      );
    } catch (archiveError) {
      setError(
        archiveError instanceof Error
          ? archiveError.message
          : "Artikelstatus wijzigen is mislukt.",
      );
    }
  }

  async function removeProduct(
    product: Product,
  ) {
    const history =
      getArticleHistoryCheck(product.id);

    if (!history.canDelete) {
      setMessage("");
      setError(history.message);
      return;
    }

    const confirmed = window.confirm(
      `Artikel ${product.code} · ${product.name} definitief verwijderen?`,
    );

    if (!confirmed) {
      return;
    }

    try {
      setMessage("");
      setError("");

      await deleteProduct(product.id);
      await reload();

      if (
        propertiesProduct?.id === product.id
      ) {
        setPropertiesProduct(null);
      }

      setMessage("Artikel verwijderd.");
    } catch (deleteError) {
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : "Artikel verwijderen is mislukt.",
      );
    }
  }

  async function saveProductProperties(
    productId: string,
    input: ProductInput,
  ) {
    try {
      setMessage("");
      setError("");

      await updateProduct(productId, input);
      await reload();

      setPropertiesProduct(null);
      setMessage(
        "Artikeleigenschappen opgeslagen.",
      );
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Artikeleigenschappen opslaan is mislukt.",
      );
    }
  }

  return (
    <div>
      <ListHeader
        title="Artikelen"
        tabs={productTabs("artikelen")}
        primaryAction={{ label: "Nieuw", href: "/artikelen/nieuw" }}
        menu={[
          { label: "Artikelen importeren", href: "/artikelen/import" },
          {
            label: "Exporteren naar CSV",
            onClick: () => exportProductsCsv(sortedProducts),
          },
        ]}
      />

      {message && (
        <DetailNotice tone="success">{message}</DetailNotice>
      )}

      {error && <DetailNotice tone="danger">{error}</DetailNotice>}

      <ListCard>
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Artikel, DNA-kenmerk of leverancier"
          onApply={applyFilters}
          onReset={resetFilters}
        >
          <FilterColumn>
            <FilterField label="Collectie">
              <FilterSelect
                value={collection}
                onChange={(event) => setCollection(event.target.value)}
              >
                {collections.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </FilterSelect>
            </FilterField>
            <FilterField label="Leverancier">
              <FilterLookup
                value={supplierFilter}
                onValueChange={setSupplierFilter}
                options={lookupOptions.supplier}
              />
            </FilterField>
            <FilterField label="Type">
              <FilterLookup
                value={typeFilter}
                onValueChange={setTypeFilter}
                options={lookupOptions.type}
              />
            </FilterField>
          </FilterColumn>
          <FilterColumn>
            <FilterField label="Status">
              <FilterSelect
                value={status}
                onChange={(event) => setStatus(event.target.value)}
              >
                <option value="Actief">Actief</option>
                <option value="Concept">Concept</option>
                <option value="Inactief">Gearchiveerd</option>
                <option value="Alle statussen">Alles</option>
              </FilterSelect>
            </FilterField>
            <FilterField label="Voorraad">
              <FilterChecks
                options={STOCK_OPTIONS}
                value={stockFilter}
                onChange={setStockFilter}
              />
            </FilterField>
            <FilterField label="Materiaal">
              <FilterLookup
                value={materialFilter}
                onValueChange={setMaterialFilter}
                options={lookupOptions.material}
              />
            </FilterField>
          </FilterColumn>
        </FilterBar>

        <ArticlesGridToolbar
          sortKey={sortKey}
          sortDirection={sortDirection}
          visibleColumns={visibleColumns}
          onSortKeyChange={setSortKey}
          onSortDirectionChange={setSortDirection}
          onVisibleColumnsChange={setVisibleColumns}
        />

        <BulkActionToolbar
          selectedCount={selectedIds.length}
          onOpen={() => {
            const product = selectedProducts[0];
            if (product) {
              router.push(`/artikelen/${product.id}`);
            }
          }}
          onEdit={() => setBulkDrawerOpen(true)}
          onExport={exportSelectedProducts}
          onArchive={() => {
            void archiveSelectedProducts();
          }}
          onDelete={() => {
            void deleteSelectedProducts();
          }}
          onClear={() => setSelectedIds([])}
        />

        <DataList
          rows={sortedProducts}
          columns={articleColumns}
          getRowKey={(product) => product.id}
          onRowClick={(product) => router.push(`/artikelen/${product.id}`)}
          sort={{
            key: sortKey,
            direction: sortDirection === "ascending" ? "asc" : "desc",
          }}
          onSortChange={(next) => {
            setSortKey(next.key as ArticleSortKey);
            setSortDirection(next.direction === "asc" ? "ascending" : "descending");
          }}
          selection={{ selected: selectedIds, onChange: setSelectedIds }}
          emptyMessage={
            isLoaded
              ? "Geen artikelen gevonden. Pas je zoekterm of filters aan."
              : "Artikelen laden..."
          }
          footerLeft={
            <>
              <ListLinkButton href="/voorraad">Voorraad</ListLinkButton>
              <ListLinkButton href="/collecties">Collecties</ListLinkButton>
            </>
          }
          resultLabel={(count) => `${count} ${count === 1 ? "artikel" : "artikelen"}`}
        />
      </ListCard>

      <ArticlePropertiesDrawer
        product={propertiesProduct}
        onClose={() =>
          setPropertiesProduct(null)
        }
        onSave={(productId, input) => {
          void saveProductProperties(
            productId,
            input,
          );
        }}
      />

      <ArticlesBulkDrawer
        open={bulkDrawerOpen}
        selectedCount={
          selectedProducts.length
        }
        collections={bulkCollections}
        onClose={() =>
          setBulkDrawerOpen(false)
        }
        onSave={(changes) => {
          void saveBulkChanges(changes);
        }}
      />
    </div>
  );
}