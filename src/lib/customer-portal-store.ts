import "server-only";

import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { createClient as createAdminClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  CustomerPortalRecord,
  PortalStatus,
  PublicPortalRecord,
} from "@/lib/customer-portal-types";

/**
 * Orderportal-links staan in Supabase (tabel customer_portal_links).
 *
 * - Een link maken gebeurt door een ingelogde medewerker, met diens eigen
 *   sessie; de database controleert dat het om de eigen organisatie gaat.
 * - De klant heeft geen account. De openbare routes (/api/customer-portal/
 *   [token]/...) zoeken de link daarom op de server op met de
 *   service-rolsleutel. De code-hash en de PDF gaan nooit naar de browser
 *   zonder geldige code.
 */

type Row = Record<string, unknown>;

let adminClient: SupabaseClient | null = null;

function getAdminClient() {
  if (adminClient) return adminClient;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    throw new Error(
      "De orderportal is nog niet ingesteld: SUPABASE_SERVICE_ROLE_KEY ontbreekt op de server.",
    );
  }

  adminClient = createAdminClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return adminClient;
}

export function createPortalToken() {
  return randomBytes(24).toString("base64url");
}

export function createVerificationCode() {
  return String(randomInt(100000, 1000000));
}

export function hashValue(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function verifyHash(value: string, expectedHash: string) {
  const actual = Buffer.from(hashValue(value), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function fromRow(row: Row): CustomerPortalRecord {
  return {
    id: String(row.id),
    token: String(row.token),
    verificationCodeHash: String(row.verification_code_hash),
    createdAt: String(row.created_at),
    expiresAt: String(row.expires_at),
    status: String(row.status) as PortalStatus,
    viewedAt: row.viewed_at ? String(row.viewed_at) : null,
    pdfDownloadedAt: row.pdf_downloaded_at ? String(row.pdf_downloaded_at) : null,
    order: row.order_snapshot as CustomerPortalRecord["order"],
    company: row.company_snapshot as CustomerPortalRecord["company"],
    pdfFilename: String(row.pdf_filename ?? ""),
    pdfBase64: String(row.pdf_base64 ?? ""),
    documentHash: String(row.document_hash),
    approval: (row.approval ?? null) as CustomerPortalRecord["approval"],
  };
}

/** Velden die na het aanmaken kunnen veranderen. */
function changesToRow(record: CustomerPortalRecord) {
  return {
    status: record.status,
    viewed_at: record.viewedAt,
    pdf_downloaded_at: record.pdfDownloadedAt,
    approval: record.approval,
    expires_at: record.expiresAt,
    updated_at: new Date().toISOString(),
  };
}

/**
 * Nieuwe link opslaan. Eerdere, nog niet goedgekeurde links voor dezelfde
 * order vervallen (zoals voorheen).
 */
export async function savePortalRecord(
  record: CustomerPortalRecord,
  context: { supabase: SupabaseClient; organizationId: string; userId: string },
) {
  const { supabase, organizationId, userId } = context;

  const { error: deleteError } = await supabase
    .from("customer_portal_links")
    .delete()
    .eq("organization_id", organizationId)
    .eq("order_id", record.order.orderId)
    .neq("status", "Goedgekeurd");

  if (deleteError) throw new Error(deleteError.message);

  const { data, error } = await supabase
    .from("customer_portal_links")
    .insert({
      organization_id: organizationId,
      token: record.token,
      verification_code_hash: record.verificationCodeHash,
      status: record.status,
      order_id: record.order.orderId,
      order_number: record.order.orderNumber,
      order_snapshot: record.order,
      company_snapshot: record.company,
      pdf_filename: record.pdfFilename,
      pdf_base64: record.pdfBase64,
      document_hash: record.documentHash,
      approval: record.approval,
      viewed_at: record.viewedAt,
      pdf_downloaded_at: record.pdfDownloadedAt,
      expires_at: record.expiresAt,
      created_by: userId,
      created_at: record.createdAt,
    })
    .select("*")
    .single();

  if (error) throw new Error(error.message);
  return fromRow(data as Row);
}

export async function getPortalByToken(token: string) {
  if (!token || token.length > 200) return null;

  const { data, error } = await getAdminClient()
    .from("customer_portal_links")
    .select("*")
    .eq("token", token)
    .maybeSingle();

  if (error) throw new Error(error.message);
  return data ? fromRow(data as Row) : null;
}

export async function updatePortal(
  token: string,
  updater: (record: CustomerPortalRecord) => CustomerPortalRecord,
) {
  const current = await getPortalByToken(token);
  if (!current) return null;

  const next = updater(current);
  const { data, error } = await getAdminClient()
    .from("customer_portal_links")
    .update(changesToRow(next))
    .eq("id", current.id)
    .select("*")
    .single();

  if (error) throw new Error(error.message);
  return fromRow(data as Row);
}

export function toPublicPortal(record: CustomerPortalRecord, verified: boolean): PublicPortalRecord {
  const { verificationCodeHash: _code, pdfBase64: _pdf, ...publicRecord } = record;
  return { ...publicRecord, verified };
}

export function isExpired(record: CustomerPortalRecord) {
  return new Date(record.expiresAt).getTime() < Date.now();
}
