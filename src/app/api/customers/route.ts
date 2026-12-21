import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { AccessError, getAccess, requireAgency } from "@/lib/auth/access";

type CustomerPayload = {
  customer: Record<string, unknown>;
  crm?: Record<string, unknown>;
};

type ApiContext = {
  organizationId: string;
  supabase: Awaited<ReturnType<typeof createClient>>;
  isAgent: boolean;
  agencyId: string | null;
};

class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

function rowToCustomer(row: Record<string, unknown>) {
  const profile = asRecord(row.profile);
  const crm = asRecord(profile.crm);

  const street = String(crm.street ?? "").trim();
  const houseNumber = String(
    crm.houseNumber ?? "",
  ).trim();
  const houseNumberAddition = String(
    crm.houseNumberAddition ?? "",
  ).trim();

  const crmAddress = [
    street,
    [houseNumber, houseNumberAddition]
      .filter(Boolean)
      .join(" "),
  ]
    .filter(Boolean)
    .join(" ")
    .trim();

  return {
    ...profile,
    id: String(row.legacy_id ?? row.id ?? ""),
    customerNumber: String(row.customer_number ?? ""),
    // alleen als de kolom bestaat (na de agentmigratie)
    ...("agency_id" in row
      ? { agencyId: row.agency_id ? String(row.agency_id) : null }
      : {}),
    companyName: String(row.company_name ?? ""),
    contactPerson: String(row.contact_person ?? ""),
    email: String(row.email ?? ""),
    orderEmail: String(
      profile.orderEmail ??
      crm.orderEmail ??
      "",
    ),
    orderCc: String(
      profile.orderCc ??
      crm.orderCc ??
      "",
    ),
    invoiceEmail: String(
      profile.invoiceEmail ??
      crm.invoiceEmail ??
      "",
    ),
    invoiceCc: String(
      profile.invoiceCc ??
      crm.invoiceCc ??
      "",
    ),
    deliveryEmail: String(
      profile.deliveryEmail ??
      crm.deliveryEmail ??
      "",
    ),
    deliveryCc: String(
      profile.deliveryCc ??
      crm.deliveryCc ??
      "",
    ),
    phone: String(row.phone ?? ""),
    address: String(
      row.address ??
        profile.address ??
        crmAddress ??
        "",
    ),
    postalCode: String(
      row.postal_code ??
        profile.postalCode ??
        crm.postalCode ??
        "",
    ),
    city: String(row.city ?? ""),
    country: String(profile.country ?? row.country_code ?? "Nederland"),
    chamberOfCommerceNumber: String(
      row.chamber_of_commerce_number ?? "",
    ),
    customerType: String(profile.customerType ?? "Zakelijk"),
    vatNumber: String(row.vat_number ?? ""),
    vatNumberStatus: String(
      profile.vatNumberStatus ?? "Niet gecontroleerd",
    ),
    vatNumberCheckedAt: String(profile.vatNumberCheckedAt ?? ""),
    transactionNature: String(
      profile.transactionNature ?? "Goederen",
    ),
    language: String(
      profile.language ?? row.language ?? "Nederlands",
    ),
    paymentDays: Number(row.payment_days ?? 30),
    paymentDiscountPercentage: Number(
      profile.paymentDiscountPercentage ?? 0,
    ),
    paymentDiscountDays: Number(
      profile.paymentDiscountDays ?? 0,
    ),
    discountPercentage: Number(profile.discountPercentage ?? 0),
    priceListId: String(
      profile.priceListId ?? "price-list-standard",
    ),
    status: row.active === false ? "Inactief" : "Actief",
    crm: asRecord(profile.crm),
  };
}

function customerToRow(
  organizationId: string,
  payload: CustomerPayload,
) {
  const customer = payload.customer;
  const crm = asRecord(
    payload.crm ?? customer.crm,
  );

  const street = String(crm.street ?? "").trim();
  const houseNumber = String(
    crm.houseNumber ?? "",
  ).trim();
  const houseNumberAddition = String(
    crm.houseNumberAddition ?? "",
  ).trim();

  const crmAddress = [
    street,
    [houseNumber, houseNumberAddition]
      .filter(Boolean)
      .join(" "),
  ]
    .filter(Boolean)
    .join(" ")
    .trim();

  const crmPostalCode = String(
    crm.postalCode ?? "",
  )
    .trim()
    .toUpperCase();

  return {
    organization_id: organizationId,
    legacy_id: String(customer.id ?? "") || null,
    customer_number: String(customer.customerNumber ?? ""),
    company_name: String(customer.companyName ?? ""),
    contact_person:
      String(customer.contactPerson ?? "") || null,
    email: String(customer.email ?? "") || null,
    phone: String(customer.phone ?? "") || null,
    address:
      String(customer.address ?? "").trim() ||
      crmAddress ||
      null,
    postal_code:
      String(customer.postalCode ?? "")
        .trim()
        .toUpperCase() ||
      crmPostalCode ||
      null,
    city: String(customer.city ?? "") || null,
    country_code: String(customer.countryCode ?? "NL"),
    chamber_of_commerce_number:
      String(customer.chamberOfCommerceNumber ?? "") || null,
    vat_number: String(customer.vatNumber ?? "") || null,
    language: String(customer.language ?? "Nederlands"),
    payment_days: Number(customer.paymentDays ?? 30),
    active: customer.status !== "Inactief",
    profile: {
      ...customer,
      address:
        String(customer.address ?? "").trim() ||
        crmAddress,
      postalCode:
        String(customer.postalCode ?? "")
          .trim()
          .toUpperCase() ||
        crmPostalCode,
      crm:
        payload.crm ?? customer.crm ?? null,
    },
    ...(customer.agencyId !== undefined
      ? { agency_id: String(customer.agencyId ?? "") || null }
      : {}),
    updated_at: new Date().toISOString(),
  };
}

async function getApiContext(): Promise<ApiContext> {
  try {
    const access = await getAccess();
    requireAgency(access);
    return {
      organizationId: access.organizationId,
      supabase: access.supabase,
      isAgent: access.isAgent,
      agencyId: access.agencyId,
    };
  } catch (error) {
    if (error instanceof AccessError) {
      throw new ApiError(error.message, error.status);
    }
    throw error;
  }
}

function errorResponse(error: unknown) {
  if (error instanceof ApiError) {
    return NextResponse.json(
      { error: error.message },
      { status: error.status },
    );
  }

  return NextResponse.json(
    {
      error:
        error instanceof Error
          ? error.message
          : "De klantbewerking is mislukt.",
    },
    { status: 500 },
  );
}

export async function GET() {
  try {
    const { organizationId, supabase, isAgent, agencyId } = await getApiContext();

    let query = supabase
      .from("customers")
      .select("*")
      .eq("organization_id", organizationId);

    // Een agent ziet alleen de klanten van het eigen agentschap.
    if (isAgent) query = query.eq("agency_id", agencyId);

    const { data, error } = await query.order("company_name");

    if (error) {
      throw new ApiError(error.message, 500);
    }

    return NextResponse.json(
      (data ?? []).map((row) =>
        rowToCustomer(row as Record<string, unknown>),
      ),
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const payload = (await request.json()) as CustomerPayload;

    const { organizationId, supabase, isAgent, agencyId } = await getApiContext();

    if (isAgent && payload.customer) {
      // Een agent werkt alleen met klanten van het eigen agentschap. Een
      // nieuwe klant krijgt het klantnummer van de server, zodat het nooit
      // botst met een klant die de agent niet kan zien.
      const legacyId = String(payload.customer.id ?? "");
      const number = String(payload.customer.customerNumber ?? "");
      const { data: visible } = await supabase
        .from("customers")
        .select("customer_number, legacy_id")
        .eq("organization_id", organizationId)
        .eq("agency_id", agencyId);
      const existing = (visible ?? []).find(
        (row) =>
          (legacyId && String(row.legacy_id ?? "") === legacyId) ||
          (number && String(row.customer_number ?? "") === number),
      );

      if (!existing) {
        const { data: nextNumber, error: numberError } = await supabase.rpc(
          "next_customer_number",
          { p_organization_id: organizationId },
        );
        if (numberError || typeof nextNumber !== "string") {
          throw new ApiError("Klantnummer kon niet worden bepaald.", 500);
        }
        payload.customer.customerNumber = nextNumber;
      } else {
        payload.customer.customerNumber = existing.customer_number;
      }

      payload.customer.agencyId = agencyId;
    }

    if (
      !payload.customer?.companyName ||
      !payload.customer?.customerNumber
    ) {
      throw new ApiError(
        "Klantnummer en bedrijfsnaam zijn verplicht.",
        400,
      );
    }

    const row = customerToRow(organizationId, payload);

    const { data, error } = await supabase
      .from("customers")
      .upsert(row, {
        onConflict: "organization_id,customer_number",
      })
      .select("*")
      .single();

    if (error) {
      throw new ApiError(error.message, 500);
    }

    return NextResponse.json(
      rowToCustomer(data as Record<string, unknown>),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
