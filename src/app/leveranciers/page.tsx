"use client";

import {
  useEffect,
  useMemo,
  useState,
} from "react";
import Link from "next/link";
import {
  DataList,
  DetailHeader,
  DetailLink,
  DetailNotice,
  FilterBar,
  FilterColumn,
  FilterField,
  FilterLookup,
  FilterSelect,
  ListCard,
  ListHeader,
  ListLinkButton,
  StatusDot,
  downloadCsv,
  exactButton,
  matchesWords,
  uniqueOptions,
  type ListColumn,
} from "@/components/ui/exact-list";
import { purchaseTabs } from "@/components/ui/exact-list/tabs";
import { createClient } from "@/lib/supabase/client";
import { SupplierAddressesTab } from "./components/SupplierAddressesTab";
import { SupplierContactsTab } from "./components/SupplierContactsTab";
import { SupplierFinancialTab } from "./components/SupplierFinancialTab";
import { SupplierGeneralTab } from "./components/SupplierGeneralTab";
import { SupplierNotesTab } from "./components/SupplierNotesTab";
import {
  createEmptyAddress,
  createEmptyPaymentTerm,
  createEmptySupplier,
  createSupplierId,
  supplierTabs,
  type Address,
  type Contact,
  type PaymentTerm,
  type Supplier,
  type SupplierNote,
  type SupplierTab,
} from "./components/types";
import styles from "./suppliers.module.css";

type SupplierRow = {
  id: string;
  organization_id: string;
  supplier_number: string;
  company_name: string;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  address?: string | null;
  postal_code?: string | null;
  city?: string | null;
  province?: string | null;
  country_code?: string | null;
  vat_number?: string | null;
  eori_number?: string | null;
  currency?: string | null;
  moq?: number | string | null;
  mov?: number | string | null;
  lead_time_days?: number | null;
  payment_terms?: unknown;
  notes?: string | null;
  active?: boolean | null;
};

type SupplierCrmData = {
  contacts?: Contact[];
  addresses?: Address[];
  notes?: SupplierNote[];
  purchaseOrderEmail?: string;
  purchaseOrderCc?: string;
  deviationEmail?: string;
  deviationCc?: string;
  generalCc?: string;
};

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function getErrorMessage(
  error: unknown,
  fallback: string,
): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (!isRecord(error)) {
    return fallback;
  }

  const parts = [
    typeof error.message === "string"
      ? error.message
      : "",
    typeof error.details === "string"
      ? error.details
      : "",
    typeof error.hint === "string"
      ? error.hint
      : "",
    typeof error.code === "string"
      ? `Code: ${error.code}`
      : "",
  ].filter(Boolean);

  return parts.length > 0
    ? parts.join(" — ")
    : fallback;
}

function parseCrmData(
  value: string | null | undefined,
): SupplierCrmData {
  if (!value) {
    return {};
  }

  try {
    const parsedValue: unknown = JSON.parse(value);

    if (!isRecord(parsedValue)) {
      return {};
    }

    return {
      contacts: Array.isArray(parsedValue.contacts)
        ? (parsedValue.contacts as Contact[])
        : undefined,
      addresses: Array.isArray(parsedValue.addresses)
        ? (parsedValue.addresses as Address[])
        : undefined,
      notes: Array.isArray(parsedValue.notes)
        ? (parsedValue.notes as SupplierNote[])
        : undefined,
      purchaseOrderEmail: typeof parsedValue.purchaseOrderEmail === "string" ? parsedValue.purchaseOrderEmail : undefined,
      purchaseOrderCc: typeof parsedValue.purchaseOrderCc === "string" ? parsedValue.purchaseOrderCc : undefined,
      deviationEmail: typeof parsedValue.deviationEmail === "string" ? parsedValue.deviationEmail : undefined,
      deviationCc: typeof parsedValue.deviationCc === "string" ? parsedValue.deviationCc : undefined,
      generalCc: typeof parsedValue.generalCc === "string" ? parsedValue.generalCc : undefined,
    };
  } catch {
    return {};
  }
}

function serializeCrmData(
  supplier: Supplier,
): string {
  return JSON.stringify({
    version: 1,
    contacts: supplier.contacts,
    addresses: supplier.addresses,
    notes: supplier.notes,
    purchaseOrderEmail: supplier.purchaseOrderEmail,
    purchaseOrderCc: supplier.purchaseOrderCc,
    deviationEmail: supplier.deviationEmail,
    deviationCc: supplier.deviationCc,
    generalCc: supplier.generalCc,
  });
}

function parsePaymentTerms(
  value: unknown,
): PaymentTerm[] {
  if (!Array.isArray(value) || value.length === 0) {
    return [createEmptyPaymentTerm()];
  }

  return value as PaymentTerm[];
}

function parseSupplier(
  row: SupplierRow,
): Supplier {
  const crm = parseCrmData(row.notes);

  const legacyContacts: Contact[] = [];

  const fallbackAddresses: Address[] =
    row.address || row.city
      ? [
          {
            ...createEmptyAddress(),
            label: "Hoofdadres",
            type: "Bezoekadres",
            street: row.address ?? "",
            postalCode: row.postal_code ?? "",
            city: row.city ?? "",
            province: row.province ?? "",
            country:
              row.country_code ?? "Nederland",
            email: row.email ?? "",
            phone: row.phone ?? "",
            primary: true,
          },
        ]
      : [];

  const fallbackNotes: SupplierNote[] =
    row.notes && Object.keys(crm).length === 0
      ? [
          {
            id: createSupplierId("note"),
            text: row.notes,
            createdAt: new Date().toISOString(),
          },
        ]
      : [];

  return {
    id: row.id,
    organizationId: row.organization_id,
    supplierNumber: row.supplier_number,
    companyName: row.company_name,
    email: row.email ?? "",
    phone: row.phone ?? "",
    website: row.website ?? "",
    vatNumber: row.vat_number ?? "",
    eoriNumber: row.eori_number ?? "",
    currency: row.currency ?? "EUR",
    moq:
      row.moq === null ||
      row.moq === undefined
        ? null
        : Number(row.moq),
    mov:
      row.mov === null ||
      row.mov === undefined
        ? null
        : Number(row.mov),
    leadTimeDays:
      row.lead_time_days ?? null,
    purchaseOrderEmail: crm.purchaseOrderEmail ?? "",
    purchaseOrderCc: crm.purchaseOrderCc ?? "",
    deviationEmail: crm.deviationEmail ?? "",
    deviationCc: crm.deviationCc ?? "",
    generalCc: crm.generalCc ?? "",
    contacts:
      crm.contacts ?? legacyContacts,
    addresses:
      crm.addresses ?? fallbackAddresses,
    paymentTerms: parsePaymentTerms(
      row.payment_terms,
    ),
    notes: crm.notes ?? fallbackNotes,
    status:
      row.active === false
        ? "Inactief"
        : "Actief",
  };
}

async function executeSupplierMutation(
  supabase: ReturnType<typeof createClient>,
  mode: "insert" | "update",
  payload: Record<string, unknown>,
  supplierId: string,
  organizationId: string,
) {
  const mutablePayload = { ...payload };

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const query = mode === "update"
      ? supabase.from("suppliers").update(mutablePayload).eq("id", supplierId).eq("organization_id", organizationId)
      : supabase.from("suppliers").insert(mutablePayload);
    const result = await query.select("*").single();

    if (!result.error) return result;

    const errorText = [
      result.error.message,
      result.error.details,
      result.error.hint,
    ]
      .filter(Boolean)
      .join(" ");

    const missingColumn =
      errorText.match(
        /Could not find the ["']([a-zA-Z0-9_]+)["'] column/i,
      )?.[1] ??
      errorText.match(
        /(?:column|field) ["']?([a-zA-Z0-9_]+)["']?/i,
      )?.[1];

    if (
      result.error.code !== "PGRST204" ||
      !missingColumn ||
      !(missingColumn in mutablePayload)
    ) {
      return result;
    }

    delete mutablePayload[missingColumn];
  }

  throw new Error("Leverancier kon niet worden opgeslagen door meerdere ontbrekende databasevelden.");
}

export default function SuppliersPage() {
  const supabase = useMemo(
    () => createClient(),
    [],
  );

  const [items, setItems] = useState<Supplier[]>([]);
  const [form, setForm] = useState<Supplier>(
    createEmptySupplier(),
  );
  const [showForm, setShowForm] = useState(false);
  const [activeTab, setActiveTab] =
    useState<SupplierTab>("Algemeen");
  const [search, setSearch] = useState("");
  const [organizationId, setOrganizationId] =
    useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [newNote, setNewNote] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function loadSuppliers() {
      try {
        setError("");

        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();

        if (userError) {
          throw userError;
        }

        if (!user) {
          throw new Error(
            "Je bent niet ingelogd.",
          );
        }

        const {
          data: preferences,
          error: preferencesError,
        } = await supabase
          .from("user_preferences")
          .select("active_organization_id")
          .eq("user_id", user.id)
          .maybeSingle();

        if (preferencesError) {
          throw preferencesError;
        }

        let currentOrganizationId =
          preferences?.active_organization_id ?? "";

        if (!currentOrganizationId) {
          const {
            data: membership,
            error: membershipError,
          } = await supabase
            .from("organization_members")
            .select("organization_id")
            .eq("user_id", user.id)
            .eq("active", true)
            .limit(1)
            .maybeSingle();

          if (membershipError) {
            throw membershipError;
          }

          currentOrganizationId =
            membership?.organization_id ?? "";
        }

        if (!currentOrganizationId) {
          throw new Error(
            "Geen actieve organisatie gevonden.",
          );
        }

        const {
          data,
          error: loadError,
        } = await supabase
          .from("suppliers")
          .select("*")
          .eq(
            "organization_id",
            currentOrganizationId,
          )
          .order("company_name");

        if (loadError) {
          throw loadError;
        }

        if (!cancelled) {
          setOrganizationId(
            currentOrganizationId,
          );

          setItems(
            ((data ?? []) as SupplierRow[]).map(
              parseSupplier,
            ),
          );
        }
      } catch (caughtError) {
        if (!cancelled) {
          setError(
            getErrorMessage(
              caughtError,
              "Leveranciers laden is mislukt.",
            ),
          );
        }
      }
    }

    void loadSuppliers();

    return () => {
      cancelled = true;
    };
  }, [supabase]);

  const [supplierFilter, setSupplierFilter] = useState("");
  const [cityFilter, setCityFilter] = useState("");
  const [countryFilter, setCountryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("Alles");
  // Filters gelden pas na "Toepassen".
  const [applied, setApplied] = useState({
    search: "",
    supplier: "",
    city: "",
    country: "",
    status: "Alles",
  });

  function applyFilters() {
    setApplied({
      search,
      supplier: supplierFilter,
      city: cityFilter,
      country: countryFilter,
      status: statusFilter,
    });
  }

  function resetFilters() {
    setSearch("");
    setSupplierFilter("");
    setCityFilter("");
    setCountryFilter("");
    setStatusFilter("Alles");
    setApplied({ search: "", supplier: "", city: "", country: "", status: "Alles" });
  }

  const filteredItems = useMemo(() => {
    const query = applied.search.trim();

    return items.filter((supplier) => {
      if (applied.status !== "Alles" && supplier.status !== applied.status) return false;
      if (
        applied.supplier &&
        !matchesWords(`${supplier.companyName} ${supplier.supplierNumber}`, applied.supplier)
      ) {
        return false;
      }
      if (
        applied.city &&
        !supplier.addresses.some((address) => matchesWords(address.city ?? "", applied.city))
      ) {
        return false;
      }
      if (
        applied.country &&
        !supplier.addresses.some((address) => matchesWords(address.country ?? "", applied.country))
      ) {
        return false;
      }
      if (!query) return true;

      const searchableValues = [
        supplier.supplierNumber,
        supplier.companyName,
        supplier.email,
        supplier.phone,
        supplier.vatNumber,
        supplier.eoriNumber,
        ...supplier.contacts.flatMap((contact) => [
          contact.firstName,
          contact.lastName,
          contact.role,
          contact.department,
          ...contact.emails,
          ...contact.phones,
        ]),
        ...supplier.addresses.flatMap((address) => [
          address.label,
          address.street,
          address.houseNumber,
          address.postalCode,
          address.city,
          address.province,
          address.country,
        ]),
      ];

      return matchesWords(searchableValues.join(" "), query);
    });
  }, [items, applied]);

  function nextSupplierNumber(): string {
    const highestNumber = items.reduce(
      (highest, supplier) => {
        const match =
          supplier.supplierNumber.match(/\d+$/);

        const value = Number(
          match?.[0] ?? 0,
        );

        return Math.max(highest, value);
      },
      0,
    );

    return `LEV-${String(
      highestNumber + 1,
    ).padStart(4, "0")}`;
  }

  function startCreate() {
    setForm({
      ...createEmptySupplier(),
      supplierNumber: nextSupplierNumber(),
    });
    setActiveTab("Algemeen");
    setNewNote("");
    setMessage("");
    setError("");
    setShowForm(true);
  }

  function startEdit(supplier: Supplier) {
    setForm({
      ...supplier,
      contacts: supplier.contacts.map(
        (contact) => ({
          ...contact,
          emails: [...contact.emails],
          phones: [...contact.phones],
        }),
      ),
      addresses: supplier.addresses.map(
        (address) => ({
          ...address,
        }),
      ),
      paymentTerms:
        supplier.paymentTerms.map(
          (paymentTerm) => ({
            ...paymentTerm,
          }),
        ),
      notes: supplier.notes.map((note) => ({
        ...note,
      })),
    });

    setActiveTab("Algemeen");
    setNewNote("");
    setMessage("");
    setError("");
    setShowForm(true);

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }

  function closeForm() {
    setShowForm(false);
    setForm(createEmptySupplier());
    setActiveTab("Algemeen");
    setNewNote("");
    setError("");
  }

  async function saveSupplier() {
    try {
      setError("");
      setMessage("");

      if (!organizationId) {
        throw new Error(
          "Geen actieve organisatie gevonden.",
        );
      }

      if (!form.companyName.trim()) {
        throw new Error(
          "Vul een bedrijfsnaam in.",
        );
      }

      const paymentTotal =
        form.paymentTerms.reduce(
          (total, paymentTerm) =>
            total +
            Number(
              paymentTerm.percentage || 0,
            ),
          0,
        );

      if (
        form.paymentTerms.length > 0 &&
        Math.abs(paymentTotal - 100) > 0.01
      ) {
        throw new Error(
          `Betaalafspraken moeten samen 100% zijn. Nu ${paymentTotal}%.`,
        );
      }

      const primaryAddress =
        form.addresses.find(
          (address) => address.primary,
        ) ?? form.addresses[0];

      const primaryContact =
        form.contacts.find(
          (contact) => contact.primary,
        ) ?? form.contacts[0];

      const supplierNumber =
        form.supplierNumber.trim() ||
        nextSupplierNumber();

      const email =
        primaryContact?.emails.find(
          (value) => value.trim(),
        )?.trim() ??
        form.email.trim();

      const phone =
        primaryContact?.phones.find(
          (value) => value.trim(),
        )?.trim() ??
        form.phone.trim();

      const payload = {
        organization_id: organizationId,
        supplier_number: supplierNumber,
        company_name:
          form.companyName.trim(),
        email,
        phone,
        website: form.website.trim(),
        address: [
          primaryAddress?.street,
          primaryAddress?.houseNumber,
        ]
          .filter(Boolean)
          .join(" ")
          .trim(),
        postal_code:
          primaryAddress?.postalCode.trim() ??
          "",
        city:
          primaryAddress?.city.trim() ?? "",
        province:
          primaryAddress?.province.trim() ??
          "",
        country:
          primaryAddress?.country.trim() ||
          "Nederland",
        vat_number:
          form.vatNumber.trim().toUpperCase(),
        eori_number:
          form.eoriNumber.trim().toUpperCase(),
        currency: form.currency,
        moq: form.moq,
        mov: form.mov,
        lead_time_days: form.leadTimeDays,
        payment_terms: form.paymentTerms,
        notes: serializeCrmData(form),
        active: form.status === "Actief",
      };

      const result = await executeSupplierMutation(
        supabase,
        form.id ? "update" : "insert",
        payload,
        form.id,
        organizationId,
      );

      if (result.error) {
        throw result.error;
      }

      if (!result.data) {
        throw new Error(
          "De leverancier is niet teruggekomen uit de database.",
        );
      }

      const savedSupplier = parseSupplier(
        result.data as SupplierRow,
      );

      setItems((currentItems) => {
        if (form.id) {
          return currentItems.map(
            (supplier) =>
              supplier.id === form.id
                ? savedSupplier
                : supplier,
          );
        }

        return [...currentItems, savedSupplier].sort(
          (firstSupplier, secondSupplier) =>
            firstSupplier.companyName.localeCompare(
              secondSupplier.companyName,
              "nl-NL",
            ),
        );
      });

      setForm(savedSupplier);
      setMessage("Leverancier opgeslagen.");
      setShowForm(false);
    } catch (caughtError) {
      setError(
        getErrorMessage(
          caughtError,
          "Leverancier opslaan is mislukt.",
        ),
      );
    }
  }

  async function toggleSupplierStatus() {
    if (!form.id) return;
    const nextStatus = form.status === "Actief" ? "Inactief" : "Actief";
    const { error: statusError } = await supabase.from("suppliers").update({ active: nextStatus === "Actief" }).eq("id", form.id).eq("organization_id", organizationId);
    if (statusError) { setError(getErrorMessage(statusError, "Status wijzigen is mislukt.")); return; }
    setItems(current => current.map(item => item.id === form.id ? { ...item, status: nextStatus } : item));
    setForm(current => ({ ...current, status: nextStatus }));
    setMessage(nextStatus === "Actief" ? "Leverancier geactiveerd." : "Leverancier gearchiveerd.");
  }

  async function deleteSupplier() {
    if (!form.id || !window.confirm(`Leverancier ${form.companyName} definitief verwijderen?`)) return;
    const { error: deleteError } = await supabase.from("suppliers").delete().eq("id", form.id).eq("organization_id", organizationId);
    if (deleteError) { setError(getErrorMessage(deleteError, "Leverancier verwijderen is mislukt.")); return; }
    setItems(current => current.filter(item => item.id !== form.id));
    closeForm();
    setMessage("Leverancier verwijderd.");
  }

  function primaryOf(supplier: Supplier) {
    const contact =
      supplier.contacts.find((item) => item.primary) ?? supplier.contacts[0];
    const address =
      supplier.addresses.find((item) => item.primary) ?? supplier.addresses[0];
    return { contact, address };
  }

  const lookupOptions = {
    supplier: uniqueOptions(
      items.map((item) => ({ value: item.companyName, detail: item.supplierNumber })),
    ),
    city: uniqueOptions(items.map((item) => primaryOf(item).address?.city && { value: primaryOf(item).address!.city })),
    country: uniqueOptions(
      items.map((item) => primaryOf(item).address?.country && { value: primaryOf(item).address!.country }),
    ),
  };

  const columns: ListColumn<Supplier>[] = [
    {
      key: "number",
      header: "Code",
      render: (item) => item.supplierNumber,
      sortValue: (item) => item.supplierNumber,
    },
    {
      key: "details",
      header: "Details",
      align: "center",
      narrow: true,
      render: (item) => <DetailLink onClick={() => startEdit(item)} />,
    },
    {
      key: "name",
      header: "Naam",
      render: (item) => item.companyName,
      sortValue: (item) => item.companyName,
    },
    {
      key: "contact",
      header: "Contactpersoon",
      render: (item) => {
        const contact = primaryOf(item).contact;
        return contact ? [contact.firstName, contact.lastName].filter(Boolean).join(" ") : "—";
      },
      sortValue: (item) => primaryOf(item).contact?.firstName ?? "",
    },
    {
      key: "email",
      header: "E-mail",
      render: (item) => primaryOf(item).contact?.emails.find(Boolean) || item.email || "—",
      sortValue: (item) => primaryOf(item).contact?.emails.find(Boolean) || item.email,
    },
    { key: "phone", header: "Telefoon", render: (item) => item.phone, sortValue: (item) => item.phone },
    {
      key: "city",
      header: "Plaats",
      render: (item) => primaryOf(item).address?.city || "—",
      sortValue: (item) => primaryOf(item).address?.city ?? "",
    },
    {
      key: "country",
      header: "Land",
      render: (item) => primaryOf(item).address?.country || "",
      sortValue: (item) => primaryOf(item).address?.country ?? "",
    },
    {
      key: "vat",
      header: "Btw-nummer",
      render: (item) => item.vatNumber || "—",
      sortValue: (item) => item.vatNumber,
    },
    {
      key: "status",
      header: "Status",
      render: (item) => (
        <StatusDot
          label={item.status === "Actief" ? "Actief" : "Gearchiveerd"}
          tone={item.status === "Actief" ? "success" : "neutral"}
        />
      ),
      sortValue: (item) => item.status,
    },
  ];

  if (showForm) {
    return (
      <div className="page-shell">
        <DetailHeader
          breadcrumb={[
            { label: "Overzicht", href: "/" },
            { label: "Leveranciers", onClick: closeForm },
            { label: "Leverancier" },
          ]}
          title={
            form.id
              ? `${form.supplierNumber} · ${form.companyName}`
              : form.companyName || "Nieuwe leverancier"
          }
          onBack={closeForm}
          actions={
            <>
              <button
                type="button"
                className={exactButton.primary}
                onClick={() => {
                  void saveSupplier();
                }}
              >
                Opslaan
              </button>
              {form.id && (
                <button
                  type="button"
                  className={exactButton.outline}
                  onClick={() => void toggleSupplierStatus()}
                >
                  {form.status === "Actief" ? "Archiveren" : "Activeren"}
                </button>
              )}
              {form.id && (
                <Link href="/inkoop/nieuw" className={exactButton.outline}>
                  Inkooporder
                </Link>
              )}
              {form.id && (
                <button
                  type="button"
                  className={exactButton.danger}
                  onClick={() => void deleteSupplier()}
                >
                  Verwijderen
                </button>
              )}
              <button type="button" className={exactButton.outline} onClick={closeForm}>
                Annuleren
              </button>
            </>
          }
        />

        {message && <DetailNotice tone="success">{message}</DetailNotice>}
        {error && <DetailNotice tone="danger">{error}</DetailNotice>}

        <ListHeader
          title=""
          hideTitle
          tabs={supplierTabs.map((tab) => ({
            label: tab,
            href: "#",
            active: activeTab === tab,
            onClick: () => setActiveTab(tab),
          }))}
        />

        <section className={styles.exactCard}>
          <div className={styles.section}>
            {activeTab === "Algemeen" && (
              <SupplierGeneralTab supplier={form} setSupplier={setForm} />
            )}
            {activeTab === "Contactpersonen" && (
              <SupplierContactsTab supplier={form} setSupplier={setForm} />
            )}
            {activeTab === "Adressen" && (
              <SupplierAddressesTab supplier={form} setSupplier={setForm} />
            )}
            {activeTab === "Financieel" && (
              <SupplierFinancialTab supplier={form} setSupplier={setForm} />
            )}
            {activeTab === "Notities" && (
              <SupplierNotesTab
                supplier={form}
                setSupplier={setForm}
                newNote={newNote}
                setNewNote={setNewNote}
              />
            )}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="page-shell">
      <ListHeader
        title="Leveranciers"
        tabs={purchaseTabs("leveranciers")}
        primaryAction={{ label: "Nieuw", onClick: startCreate }}
        menu={[
          {
            label: "Exporteren naar CSV",
            onClick: () =>
              downloadCsv(
                "stitch-leveranciers.csv",
                ["Code", "Naam", "Contactpersoon", "E-mail", "Telefoon", "Plaats", "Land", "Btw-nummer", "Status"],
                filteredItems.map((item) => {
                  const { contact, address } = primaryOf(item);
                  return [
                    item.supplierNumber,
                    item.companyName,
                    contact ? [contact.firstName, contact.lastName].filter(Boolean).join(" ") : "",
                    contact?.emails.find(Boolean) || item.email,
                    item.phone,
                    address?.city,
                    address?.country,
                    item.vatNumber,
                    item.status,
                  ];
                }),
              ),
          },
        ]}
      />

      {message && <DetailNotice tone="success">{message}</DetailNotice>}
      {error && <DetailNotice tone="danger">{error}</DetailNotice>}

      <ListCard>
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Leverancier, contact of adres"
          onApply={applyFilters}
          onReset={resetFilters}
        >
          <FilterColumn>
            <FilterField label="Leverancier">
              <FilterLookup
                value={supplierFilter}
                onValueChange={setSupplierFilter}
                options={lookupOptions.supplier}
              />
            </FilterField>
            <FilterField label="Plaats">
              <FilterLookup
                value={cityFilter}
                onValueChange={setCityFilter}
                options={lookupOptions.city}
              />
            </FilterField>
          </FilterColumn>
          <FilterColumn>
            <FilterField label="Land">
              <FilterLookup
                value={countryFilter}
                onValueChange={setCountryFilter}
                options={lookupOptions.country}
              />
            </FilterField>
            <FilterField label="Actief">
              <FilterSelect
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
              >
                <option value="Actief">Actief</option>
                <option value="Inactief">Gearchiveerd</option>
                <option value="Alles">Alles</option>
              </FilterSelect>
            </FilterField>
          </FilterColumn>
        </FilterBar>

        <DataList
          rows={filteredItems}
          columns={columns}
          getRowKey={(item) => item.id}
          onRowClick={startEdit}
          defaultSort={{ key: "name", direction: "asc" }}
          emptyMessage="Geen leveranciers gevonden."
          footerLeft={
            <>
              <ListLinkButton href="/inkoop">Inkooporders</ListLinkButton>
              <ListLinkButton href="/productie">Productie</ListLinkButton>
            </>
          }
        />
      </ListCard>
    </div>
  );
}
