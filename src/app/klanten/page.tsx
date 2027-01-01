"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useAccess } from "@/lib/access-client";
import {
  DataList,
  DetailColumn,
  DetailField,
  DetailHeader,
  DetailLink,
  DetailNotice,
  DetailSection,
  DetailSections,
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
  formatAmount,
  formatListDate,
  matchesWords,
  sumBy,
  uniqueOptions,
  type ListColumn,
} from "@/components/ui/exact-list";
import { salesTabs } from "@/components/ui/exact-list/tabs";
import { getSalesOrderTotals, loadSalesOrders, type SalesOrder } from "@/lib/sales";
import { createMasterId } from "@/lib/master-data";
import {
  deleteCustomerCloud,
  getCustomers,
  saveCustomerCloud,
  type Customer,
} from "@/lib/customers";
import { getCustomerHistoryCheck } from "@/lib/relation-history";
import {
  CustomerAddressesTab,
  CustomerContactsTab,
  CustomerFinancialTab,
  CustomerGeneralTab,
  CustomerNotesTab,
  CustomerOrdersTab,
  type CustomerContact,
  type CustomerGeneralForm,
} from "./components/CustomerTabs";
import { CustomerPortalUsers } from "@/components/customer-environment/customer-portal-users";
import styles from "./customers.module.css";

type StatusFilter = "Actief" | "Gearchiveerd" | "Alles";
type CustomerTab = "Algemeen" | "Contactpersonen" | "Adressen" | "Financieel" | "Orders" | "Klantomgeving" | "Notities";
const customerTabs: CustomerTab[] = ["Algemeen", "Contactpersonen", "Adressen", "Financieel", "Orders", "Klantomgeving", "Notities"];

type CustomerCrmData = {
  street?: string;
  houseNumber?: string;
  houseNumberAddition?: string;
  postalCode?: string;

  invoiceStreet?: string;
  invoiceHouseNumber?: string;
  invoiceHouseNumberAddition?: string;
  invoicePostalCode?: string;
  invoiceCity?: string;
  invoiceCountry?: string;

  useDifferentDeliveryAddress?: boolean;
  deliveryStreet?: string;
  deliveryHouseNumber?: string;
  deliveryHouseNumberAddition?: string;
  deliveryPostalCode?: string;
  deliveryCity?: string;
  deliveryCountry?: string;

  contacts?: CustomerContact[];

  pricingPolicy?: "company" | "custom";
  retailerMarkup?: number;
  invoiceEmail?: string;
  invoiceCc?: string;
  orderEmail?: string;
  orderCc?: string;
  deliveryEmail?: string;
  deliveryCc?: string;
};

const emptyForm: CustomerGeneralForm = {
  companyName: "",
  contactPerson: "",
  email: "",
  phone: "",

  street: "",
  houseNumber: "",
  houseNumberAddition: "",
  postalCode: "",
  city: "",
  country: "Nederland",

  invoiceStreet: "",
  invoiceHouseNumber: "",
  invoiceHouseNumberAddition: "",
  invoicePostalCode: "",
  invoiceCity: "",
  invoiceCountry: "Nederland",

  useDifferentDeliveryAddress: false,
  deliveryStreet: "",
  deliveryHouseNumber: "",
  deliveryHouseNumberAddition: "",
  deliveryPostalCode: "",
  deliveryCity: "",
  deliveryCountry: "Nederland",

  contacts: [],

  chamberOfCommerceNumber: "",
  customerType: "Zakelijk",
  vatNumber: "",
  vatNumberStatus: "Niet gecontroleerd",
  transactionNature: "Goederen",
  language: "Nederlands",

  paymentDays: "30",
  paymentDiscountPercentage: "0",
  paymentDiscountDays: "0",
  discountPercentage: "0",
  priceListId: "price-list-standard",
  pricingPolicy: "company",
  retailerMarkup: "",
  invoiceEmail: "",
  invoiceCc: "",
  orderEmail: "",
  orderCc: "",
  deliveryEmail: "",
  deliveryCc: "",
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown, fallback = "") {
  return typeof value === "string" ? value : fallback;
}

function asBoolean(value: unknown, fallback = false) {
  return typeof value === "boolean" ? value : fallback;
}

function asContacts(value: unknown): CustomerContact[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((contact): contact is CustomerContact => {
    if (!contact || typeof contact !== "object") {
      return false;
    }

    const candidate = contact as Partial<CustomerContact>;

    return (
      typeof candidate.id === "string" &&
      typeof candidate.firstName === "string" &&
      typeof candidate.lastName === "string" &&
      typeof candidate.jobTitle === "string" &&
      typeof candidate.email === "string" &&
      typeof candidate.phone === "string" &&
      typeof candidate.isPrimary === "boolean"
    );
  });
}

function customerToForm(customer: Customer): CustomerGeneralForm {
  const crm = asRecord(customer.crm);

  return {
    agencyId: customer.agencyId,
    companyName: customer.companyName,
    contactPerson: customer.contactPerson,
    email: customer.email,
    phone: customer.phone,

    street: asString(crm.street),
    houseNumber: asString(crm.houseNumber),
    houseNumberAddition: asString(crm.houseNumberAddition),
    postalCode: asString(crm.postalCode),
    city: customer.city,
    country: customer.country,

    invoiceStreet: asString(crm.invoiceStreet),
    invoiceHouseNumber: asString(crm.invoiceHouseNumber),
    invoiceHouseNumberAddition: asString(
      crm.invoiceHouseNumberAddition,
    ),
    invoicePostalCode: asString(crm.invoicePostalCode),
    invoiceCity: asString(crm.invoiceCity),
    invoiceCountry: asString(
      crm.invoiceCountry,
      customer.country,
    ),

    useDifferentDeliveryAddress: asBoolean(
      crm.useDifferentDeliveryAddress,
    ),
    deliveryStreet: asString(crm.deliveryStreet),
    deliveryHouseNumber: asString(crm.deliveryHouseNumber),
    deliveryHouseNumberAddition: asString(
      crm.deliveryHouseNumberAddition,
    ),
    deliveryPostalCode: asString(crm.deliveryPostalCode),
    deliveryCity: asString(crm.deliveryCity),
    deliveryCountry: asString(
      crm.deliveryCountry,
      customer.country,
    ),

    contacts: asContacts(crm.contacts),

    chamberOfCommerceNumber:
      customer.chamberOfCommerceNumber || "",
    customerType: customer.customerType,
    vatNumber: customer.vatNumber,
    vatNumberStatus: customer.vatNumberStatus,
    transactionNature: customer.transactionNature,
    language: customer.language,

    paymentDays: String(customer.paymentDays ?? 30),
    paymentDiscountPercentage: String(
      customer.paymentDiscountPercentage ?? 0,
    ),
    paymentDiscountDays: String(
      customer.paymentDiscountDays ?? 0,
    ),
    discountPercentage: String(
      customer.discountPercentage ?? 0,
    ),
    priceListId:
      customer.priceListId || "price-list-standard",
    pricingPolicy:
      crm.pricingPolicy === "custom" ? "custom" : "company",
    retailerMarkup:
      typeof crm.retailerMarkup === "number"
        ? String(crm.retailerMarkup).replace(".", ",")
        : "",
    invoiceEmail: asString(crm.invoiceEmail),
    invoiceCc: asString(crm.invoiceCc),
    orderEmail: asString(crm.orderEmail),
    orderCc: asString(crm.orderCc),
    deliveryEmail: asString(crm.deliveryEmail),
    deliveryCc: asString(crm.deliveryCc),
  };
}

function formToCrm(form: CustomerGeneralForm): CustomerCrmData {
  return {
    street: form.street?.trim() || "",
    houseNumber: form.houseNumber?.trim() || "",
    houseNumberAddition:
      form.houseNumberAddition?.trim() || "",
    postalCode: form.postalCode?.trim().toUpperCase() || "",

    invoiceStreet: form.invoiceStreet?.trim() || "",
    invoiceHouseNumber:
      form.invoiceHouseNumber?.trim() || "",
    invoiceHouseNumberAddition:
      form.invoiceHouseNumberAddition?.trim() || "",
    invoicePostalCode:
      form.invoicePostalCode?.trim().toUpperCase() || "",
    invoiceCity: form.invoiceCity?.trim() || "",
    invoiceCountry:
      form.invoiceCountry?.trim() || form.country,

    useDifferentDeliveryAddress:
      form.useDifferentDeliveryAddress ?? false,
    deliveryStreet: form.deliveryStreet?.trim() || "",
    deliveryHouseNumber:
      form.deliveryHouseNumber?.trim() || "",
    deliveryHouseNumberAddition:
      form.deliveryHouseNumberAddition?.trim() || "",
    deliveryPostalCode:
      form.deliveryPostalCode?.trim().toUpperCase() || "",
    deliveryCity: form.deliveryCity?.trim() || "",
    deliveryCountry:
      form.deliveryCountry?.trim() || form.country,

    contacts: form.contacts ?? [],

    pricingPolicy:
      form.pricingPolicy === "custom" ? "custom" : "company",
    retailerMarkup:
      form.pricingPolicy === "custom"
        ? parseNumber(form.retailerMarkup, 0)
        : undefined,
    invoiceEmail: form.invoiceEmail?.trim() || "",
    invoiceCc: form.invoiceCc?.trim() || "",
    orderEmail: form.orderEmail?.trim() || "",
    orderCc: form.orderCc?.trim() || "",
    deliveryEmail: form.deliveryEmail?.trim() || "",
    deliveryCc: form.deliveryCc?.trim() || "",
  };
}

function parseNumber(value: string | undefined, fallback = 0) {
  const normalized = String(value ?? "")
    .trim()
    .replace(",", ".");

  if (!normalized) {
    return fallback;
  }

  const parsed = Number(normalized);

  return Number.isFinite(parsed) ? parsed : fallback;
}

function createCustomerNumber(customers: Customer[]) {
  const highestNumber = customers.reduce((highest, customer) => {
    const numericPart = Number(
      customer.customerNumber.replace(/[^0-9]/g, ""),
    );

    return Number.isFinite(numericPart)
      ? Math.max(highest, numericPart)
      : highest;
  }, 0);

  return `KLT-${String(highestNumber + 1).padStart(4, "0")}`;
}

export default function CustomersPage() {
  const access = useAccess();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [form, setForm] =
    useState<CustomerGeneralForm>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(
    null,
  );
  const [showForm, setShowForm] = useState(false);
  const [activeTab, setActiveTab] = useState<CustomerTab>("Algemeen");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] =
    useState<StatusFilter>("Actief");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const editingCustomer = useMemo(
    () =>
      editingId
        ? customers.find(
            (customer) => customer.id === editingId,
          ) || null
        : null,
    [customers, editingId],
  );

  const [customerFilter, setCustomerFilter] = useState("");
  const [cityFilter, setCityFilter] = useState("");
  const [countryFilter, setCountryFilter] = useState("");
  // Filters gelden pas na "Toepassen".
  const [applied, setApplied] = useState({
    search: "",
    status: "Actief" as StatusFilter,
    customer: "",
    city: "",
    country: "",
  });

  function applyFilters() {
    setApplied({
      search,
      status: statusFilter,
      customer: customerFilter,
      city: cityFilter,
      country: countryFilter,
    });
  }

  function resetFilters() {
    setSearch("");
    setStatusFilter("Actief");
    setCustomerFilter("");
    setCityFilter("");
    setCountryFilter("");
    setApplied({ search: "", status: "Actief", customer: "", city: "", country: "" });
  }

  const filteredCustomers = useMemo(() => {
    const query = applied.search.trim();

    return customers
      .filter((customer) => {
        if (applied.status === "Alles") {
          return true;
        }

        if (applied.status === "Actief") {
          return customer.status === "Actief";
        }

        return customer.status === "Inactief";
      })
      .filter(
        (customer) =>
          (!applied.customer ||
            matchesWords(`${customer.companyName} ${customer.customerNumber}`, applied.customer)) &&
          (!applied.city || matchesWords(customer.city ?? "", applied.city)) &&
          (!applied.country || matchesWords(customer.country ?? "", applied.country)),
      )
      .filter((customer) => {
        if (!query) {
          return true;
        }

        const crm = asRecord(customer.crm);

        const haystack = [
          customer.customerNumber,
          customer.companyName,
          customer.contactPerson,
          customer.email,
          customer.phone,
          customer.city,
          customer.country,
          customer.chamberOfCommerceNumber,
          customer.vatNumber,
          asString(crm.street),
          asString(crm.houseNumber),
          asString(crm.postalCode),
        ].join(" ");

        return matchesWords(haystack, query);
      })
      .sort((a, b) =>
        a.companyName.localeCompare(b.companyName, "nl"),
      );
  }, [customers, applied]);

  useEffect(() => {
    let active = true;

    async function loadCustomers() {
      try {
        const result = await getCustomers();

        if (active) {
          setCustomers(result);
        }
      } catch (caughtError) {
        if (active) {
          setError(
            caughtError instanceof Error
              ? caughtError.message
              : "Klanten ophalen is niet gelukt.",
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadCustomers();

    return () => {
      active = false;
    };
  }, []);

  function updateForm(
    changes: Partial<CustomerGeneralForm>,
  ) {
    setForm((current) => ({
      ...current,
      ...changes,
    }));
  }

  function resetForm() {
    setForm(emptyForm);
    setEditingId(null);
    setShowForm(false);
    setActiveTab("Algemeen");
    setError("");
  }

  function startCreate() {
    setForm(emptyForm);
    setEditingId(null);
    setShowForm(true);
    setActiveTab("Algemeen");
    setMessage("");
    setError("");
  }

  function startEdit(customer: Customer) {
    setForm(customerToForm(customer));
    setEditingId(customer.id);
    setShowForm(true);
    setActiveTab("Algemeen");
    setMessage("");
    setError("");

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }

  function validateForm() {
    if (!form.companyName.trim()) {
      throw new Error("Vul een bedrijfsnaam in.");
    }

    if (
      form.customerType === "Zakelijk" &&
      form.country !== "Nederland" &&
      !form.vatNumber.trim()
    ) {
      throw new Error(
        "Vul bij een buitenlandse zakelijke klant een btw-nummer in.",
      );
    }

    if (parseNumber(form.paymentDays, -1) < 0) {
      throw new Error(
        "De betaaltermijn mag niet negatief zijn.",
      );
    }

    if (parseNumber(form.discountPercentage, -1) < 0) {
      throw new Error(
        "De standaardkorting mag niet negatief zijn.",
      );
    }

    if (
      parseNumber(form.paymentDiscountPercentage, -1) < 0
    ) {
      throw new Error(
        "De betalingskorting mag niet negatief zijn.",
      );
    }

    if (parseNumber(form.paymentDiscountDays, -1) < 0) {
      throw new Error(
        "Het aantal dagen voor betalingskorting mag niet negatief zijn.",
      );
    }

    if (
      form.pricingPolicy === "custom" &&
      parseNumber(form.retailerMarkup, 0) <= 0
    ) {
      throw new Error(
        "Vul bij een eigen retailmarkup een waarde groter dan 0 in.",
      );
    }
  }

  async function saveCustomer() {
    setMessage("");
    setError("");

    try {
      validateForm();
      setSaving(true);

      const customerId =
        editingCustomer?.id ||
        createMasterId("customer", form.companyName);

      const crm = formToCrm(form);

      const nextCustomer: Customer = {
        id: customerId,
        customerNumber:
          editingCustomer?.customerNumber ||
          createCustomerNumber(customers),
        companyName: form.companyName.trim(),
        contactPerson: form.contactPerson.trim(),
        email: form.email.trim(),
        ...(form.agencyId !== undefined ? { agencyId: form.agencyId || null } : {}),

        invoiceEmail: (form.invoiceEmail || "").trim(),
        invoiceCc: (form.invoiceCc || "").trim(),
        orderEmail: (form.orderEmail || "").trim(),
        orderCc: (form.orderCc || "").trim(),
        deliveryEmail: (form.deliveryEmail || "").trim(),
        deliveryCc: (form.deliveryCc || "").trim(),

        phone: form.phone.trim(),
        city: form.city.trim(),
        country: form.country,
        chamberOfCommerceNumber:
          form.chamberOfCommerceNumber.trim(),
        customerType: form.customerType,
        vatNumber: form.vatNumber.trim().toUpperCase(),
        vatNumberStatus: form.vatNumberStatus,
        vatNumberCheckedAt:
          form.vatNumberStatus === "Geldig"
            ? editingCustomer?.vatNumberStatus === "Geldig" &&
              editingCustomer.vatNumberCheckedAt
              ? editingCustomer.vatNumberCheckedAt
              : new Date().toISOString()
            : "",
        transactionNature: form.transactionNature,
        language: form.language,
        paymentDays: parseNumber(form.paymentDays, 30),
        paymentDiscountPercentage: parseNumber(
          form.paymentDiscountPercentage,
          0,
        ),
        paymentDiscountDays: parseNumber(
          form.paymentDiscountDays,
          0,
        ),
        discountPercentage: parseNumber(
          form.discountPercentage,
          0,
        ),
        priceListId:
          form.priceListId || "price-list-standard",
        status: editingCustomer?.status || "Actief",
        crm,
      };

      const savedCustomer = await saveCustomerCloud(
        nextCustomer,
        crm,
      );

      setCustomers((current) => {
        const exists = current.some(
          (customer) => customer.id === savedCustomer.id,
        );

        if (exists) {
          return current.map((customer) =>
            customer.id === savedCustomer.id
              ? savedCustomer
              : customer,
          );
        }

        return [...current, savedCustomer];
      });

      setEditingId(savedCustomer.id);
      setForm(customerToForm(savedCustomer));
      setShowForm(true);
      setMessage(
        editingCustomer
          ? "Klant is bijgewerkt."
          : "Klant is toegevoegd.",
      );
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Opslaan is niet gelukt.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(customer: Customer) {
    setMessage("");
    setError("");

    try {
      const nextCustomer: Customer = {
        ...customer,
        status:
          customer.status === "Actief"
            ? "Inactief"
            : "Actief",
      };

      const crm = asRecord(customer.crm);

      const savedCustomer = await saveCustomerCloud(
        nextCustomer,
        crm,
      );

      setCustomers((current) =>
        current.map((item) =>
          item.id === savedCustomer.id
            ? savedCustomer
            : item,
        ),
      );

      setMessage(
        savedCustomer.status === "Actief"
          ? "Klant is geactiveerd."
          : "Klant is gearchiveerd.",
      );
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Status wijzigen is niet gelukt.",
      );
    }
  }

  async function removeCustomer(customer: Customer) {
    setMessage("");
    setError("");

    const history = getCustomerHistoryCheck(customer.id);

    if (!history.canDelete) {
      setError(history.message);
      return;
    }

    const confirmed = window.confirm(
      `Klant ${customer.companyName} definitief verwijderen?`,
    );

    if (!confirmed) {
      return;
    }

    try {
      await deleteCustomerCloud(customer.id);

      setCustomers((current) =>
        current.filter((item) => item.id !== customer.id),
      );

      if (editingId === customer.id) {
        resetForm();
      }

      setMessage("Klant is verwijderd.");
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Verwijderen is niet gelukt.",
      );
    }
  }

  function customerAddress(customer: Customer) {
    const crm = asRecord(customer.crm);
    const street = asString(crm.street);
    const number = [asString(crm.houseNumber), asString(crm.houseNumberAddition)]
      .filter(Boolean)
      .join("");
    return {
      address: [street, number].filter(Boolean).join(" "),
      postalCode: asString(crm.postalCode),
    };
  }

  const lookupOptions = {
    customer: uniqueOptions(
      customers.map((c) => ({ value: c.companyName, detail: c.customerNumber })),
    ),
    city: uniqueOptions(customers.map((c) => c.city && { value: c.city })),
    country: uniqueOptions(customers.map((c) => c.country && { value: c.country })),
  };

  const columns: ListColumn<Customer>[] = [
    {
      key: "number",
      header: "Code",
      render: (c) => c.customerNumber,
      sortValue: (c) => c.customerNumber,
    },
    {
      key: "details",
      header: "Details",
      align: "center",
      narrow: true,
      render: (c) => <DetailLink onClick={() => startEdit(c)} />,
    },
    {
      key: "name",
      header: "Naam",
      render: (c) => c.companyName,
      sortValue: (c) => c.companyName,
    },
    {
      key: "contact",
      header: "Contactpersoon",
      render: (c) => c.contactPerson || "—",
      sortValue: (c) => c.contactPerson,
    },
    { key: "phone", header: "Telefoon", render: (c) => c.phone, sortValue: (c) => c.phone },
    { key: "email", header: "E-mail", render: (c) => c.email, sortValue: (c) => c.email },
    {
      key: "address",
      header: "Adres",
      render: (c) => customerAddress(c).address,
      sortValue: (c) => customerAddress(c).address,
    },
    {
      key: "postalCode",
      header: "Postcode",
      render: (c) => customerAddress(c).postalCode,
      sortValue: (c) => customerAddress(c).postalCode,
    },
    { key: "city", header: "Plaats", render: (c) => c.city, sortValue: (c) => c.city },
    { key: "country", header: "Land", render: (c) => c.country, sortValue: (c) => c.country },
    {
      key: "paymentDays",
      header: "Betaaltermijn",
      align: "right",
      render: (c) => `${c.paymentDays} dagen`,
      sortValue: (c) => c.paymentDays,
    },
    {
      key: "status",
      header: "Status",
      render: (c) => (
        <StatusDot
          label={c.status === "Actief" ? "Actief" : "Gearchiveerd"}
          tone={c.status === "Actief" ? "success" : "neutral"}
        />
      ),
      sortValue: (c) => c.status,
    },
  ];

  if (showForm) {
    return (
      <div>
        <DetailHeader
          breadcrumb={[
            { label: "Overzicht", href: "/" },
            { label: "Klanten", onClick: resetForm },
            { label: "Klant" },
          ]}
          title={
            editingCustomer
              ? `${editingCustomer.customerNumber} · ${form.companyName || editingCustomer.companyName}`
              : form.companyName || "Nieuwe klant"
          }
          onBack={resetForm}
          actions={
            <>
              <button
                type="button"
                className={exactButton.primary}
                disabled={saving}
                onClick={() => void saveCustomer()}
              >
                {saving ? "Opslaan..." : "Opslaan"}
              </button>
              {editingCustomer && !access?.isAgent && (
                <button
                  type="button"
                  className={exactButton.outline}
                  onClick={() => void toggleStatus(editingCustomer)}
                >
                  {editingCustomer.status === "Actief" ? "Archiveren" : "Activeren"}
                </button>
              )}
              {editingCustomer && (
                <Link
                  href={`/verkoop/nieuw`}
                  className={exactButton.outline}
                >
                  Verkooporder
                </Link>
              )}
              {editingCustomer && !access?.isAgent && (
                <button
                  type="button"
                  className={exactButton.danger}
                  onClick={() => void removeCustomer(editingCustomer)}
                >
                  Verwijderen
                </button>
              )}
              <button type="button" className={exactButton.outline} onClick={resetForm}>
                Annuleren
              </button>
            </>
          }
        />

        {message && <DetailNotice tone="success">{message}</DetailNotice>}
        {error && <DetailNotice tone="danger">{error}</DetailNotice>}

        {editingCustomer && (
          <DetailSections>
            <DetailSection>
              <DetailColumn>
                <DetailField label="Code">{editingCustomer.customerNumber}</DetailField>
                <DetailField label="Status">
                  <StatusDot
                    label={editingCustomer.status === "Actief" ? "Actief" : "Gearchiveerd"}
                    tone={editingCustomer.status === "Actief" ? "success" : "neutral"}
                  />
                </DetailField>
              </DetailColumn>
              <DetailColumn>
                <DetailField label="Land">{editingCustomer.country || "—"}</DetailField>
                <DetailField label="Soort">{editingCustomer.customerType || "—"}</DetailField>
              </DetailColumn>
              <DetailColumn>
                <DetailField label="Betaaltermijn">
                  {editingCustomer.paymentDays} dagen netto
                </DetailField>
                <DetailField label="Klantkorting">
                  {(editingCustomer.discountPercentage ?? 0).toLocaleString("nl-NL")}%
                </DetailField>
              </DetailColumn>
            </DetailSection>
          </DetailSections>
        )}

        <ListHeader
          title=""
          hideTitle
          tabs={customerTabs
            // De klantomgeving beheert alleen de binnendienst, voor een opgeslagen klant.
            .filter((tab) => tab !== "Klantomgeving" || (editingCustomer && !access?.isAgent))
            .map((tab) => ({
            label: tab,
            href: "#",
            active: activeTab === tab,
            onClick: () => setActiveTab(tab),
          }))}
        />

        <section className={`${styles.customerCard} ${styles.exactCard}`}>
          <div className={styles.tabContent}>
            {activeTab === "Algemeen" && <CustomerGeneralTab form={form} updateForm={updateForm} />}
            {activeTab === "Contactpersonen" && <CustomerContactsTab form={form} updateForm={updateForm} />}
            {activeTab === "Adressen" && <CustomerAddressesTab form={form} updateForm={updateForm} />}
            {activeTab === "Financieel" && <CustomerFinancialTab form={form} updateForm={updateForm} />}
            {activeTab === "Orders" &&
              (editingCustomer ? (
                <CustomerOrdersList customerId={editingCustomer.id} />
              ) : (
                <CustomerOrdersTab />
              ))}
            {activeTab === "Klantomgeving" && editingCustomer && !access?.isAgent && (
              <CustomerPortalUsers
                customerId={editingCustomer.id}
                defaultLanguage={form.language === "Engels" ? "en" : "nl"}
                defaultEmail=""
                defaultName=""
              />
            )}
            {activeTab === "Notities" && <CustomerNotesTab />}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div>
      <ListHeader
        title="Klanten"
        tabs={salesTabs("klanten")}
        primaryAction={{ label: "Nieuw", onClick: startCreate }}
        menu={[
          {
            label: "Exporteren naar CSV",
            onClick: () =>
              downloadCsv(
                "stitch-klanten.csv",
                ["Code", "Naam", "Contactpersoon", "Telefoon", "E-mail", "Adres", "Postcode", "Plaats", "Land", "Betaaltermijn", "Status"],
                filteredCustomers.map((c) => [
                  c.customerNumber,
                  c.companyName,
                  c.contactPerson,
                  c.phone,
                  c.email,
                  customerAddress(c).address,
                  customerAddress(c).postalCode,
                  c.city,
                  c.country,
                  c.paymentDays,
                  c.status === "Actief" ? "Actief" : "Gearchiveerd",
                ]),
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
          searchPlaceholder="Klantnummer, naam, adres, plaats of e-mail"
          onApply={applyFilters}
          onReset={resetFilters}
        >
          <FilterColumn>
            <FilterField label="Klant">
              <FilterLookup
                value={customerFilter}
                onValueChange={setCustomerFilter}
                options={lookupOptions.customer}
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
                onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
              >
                <option value="Actief">Actief</option>
                <option value="Gearchiveerd">Gearchiveerd</option>
                <option value="Alles">Alles</option>
              </FilterSelect>
            </FilterField>
          </FilterColumn>
        </FilterBar>

        <DataList
          rows={filteredCustomers}
          columns={columns}
          getRowKey={(c) => c.id}
          onRowClick={startEdit}
          defaultSort={{ key: "name", direction: "asc" }}
          emptyMessage={loading ? "Klanten laden..." : "Geen klanten gevonden."}
          footerLeft={
            <>
              <ListLinkButton href="/verkoop">Verkooporders</ListLinkButton>
              <ListLinkButton href="/facturen">Facturen</ListLinkButton>
            </>
          }
        />
      </ListCard>
    </div>
  );
}

function CustomerOrdersList({ customerId }: { customerId: string }) {
  const router = useRouter();
  const [orders, setOrders] = useState<SalesOrder[] | null>(null);

  useEffect(() => {
    void loadSalesOrders().then((all) =>
      setOrders(all.filter((order) => order.customerId === customerId)),
    );
  }, [customerId]);

  const columns: ListColumn<SalesOrder>[] = [
    { key: "number", header: "Ordernummer", render: (o) => o.orderNumber, sortValue: (o) => o.orderNumber },
    {
      key: "details",
      header: "Details",
      align: "center",
      narrow: true,
      render: (o) => <DetailLink href={`/verkoop/${o.id}`} />,
    },
    { key: "orderDate", header: "Orderdatum", render: (o) => formatListDate(o.orderDate), sortValue: (o) => o.orderDate },
    {
      key: "deliveryDate",
      header: "Afleverdatum",
      render: (o) => formatListDate(o.requestedDeliveryDate),
      sortValue: (o) => o.requestedDeliveryDate,
    },
    {
      key: "quantity",
      header: "Aantal",
      align: "right",
      render: (o) => getSalesOrderTotals(o).quantity,
      sortValue: (o) => getSalesOrderTotals(o).quantity,
      total: (rows) => sumBy(rows, (o) => getSalesOrderTotals(o).quantity),
    },
    {
      key: "amount",
      header: "Orderbedrag (EUR)",
      align: "right",
      render: (o) => formatAmount(getSalesOrderTotals(o).subtotal),
      sortValue: (o) => getSalesOrderTotals(o).subtotal,
      total: (rows) => formatAmount(sumBy(rows, (o) => getSalesOrderTotals(o).subtotal)),
    },
    {
      key: "status",
      header: "Orderstatus",
      render: (o) => (
        <StatusDot
          label={o.status}
          tone={
            o.status === "Verzonden" || o.status === "Gereed"
              ? "success"
              : o.status === "Geannuleerd"
                ? "danger"
                : o.status === "Gereserveerd"
                  ? "info"
                  : "neutral"
          }
        />
      ),
      sortValue: (o) => o.status,
    },
  ];

  return (
    <div style={{ padding: 10 }}>
      <DataList
        rows={orders ?? []}
        columns={columns}
        getRowKey={(o) => o.id}
        onRowClick={(o) => router.push(`/verkoop/${o.id}`)}
        defaultSort={{ key: "orderDate", direction: "desc" }}
        emptyMessage={orders ? "Deze klant heeft nog geen verkooporders." : "Orders laden..."}
        defaultPageSize={25}
      />
    </div>
  );
}
