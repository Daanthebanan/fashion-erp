import { NextResponse } from "next/server";
import { AccessError, getAccess, requireAgency } from "@/lib/auth/access";
import { getDefaultStockLocation } from "@/lib/stock-location";
import {
  releaseBatch,
  reserveBatchForOrder,
} from "@/lib/fulfillment/allocate-stock";
type Row = Record<string, unknown>;
class ApiError extends Error { constructor(message: string, public status = 500) { super(message); } }
const rec = (v: unknown): Row => v && typeof v === "object" ? v as Row : {};
const num = (v: unknown) => Number.isFinite(Number(v)) ? Number(v) : 0;
async function context() {
  try {
    const access = await getAccess();
    requireAgency(access);
    return access;
  } catch (error) {
    if (error instanceof AccessError) throw new ApiError(error.message, error.status);
    throw error;
  }
}
function line(row:Row){
  const p = rec(row.profile);

  return {
    ...p,
    id: String(row.id ?? ""),
    variantId: String(row.variant_id ?? p.variantId ?? ""),
    productId: String(row.product_id ?? p.productId ?? ""),
    sku: String(row.sku ?? p.sku ?? ""),
    color: String(row.color ?? p.color ?? ""),
    size: String(row.size ?? p.size ?? ""),
    quantity: num(row.quantity),
    deliveredQuantity: num(row.delivered_quantity),
    reservedQuantity: num(row.reserved_quantity),
    unitPrice: num(row.unit_price),
    discountPercentage: num(row.discount_percentage),
  };
}
function order(row:Row){const p=rec(row.profile);return {...p,id:String(row.id??""),orderNumber:String(row.order_number??""),orderDate:String(row.order_date??""),requestedDeliveryDate:String(row.requested_delivery_date??""),status:String(row.status??"Concept"),notes:String(row.notes??""),lines:Array.isArray(row.sales_order_lines)?(row.sales_order_lines as Row[]).map(line):[],createdAt:String(row.created_at??""),updatedAt:String(row.updated_at??""),createdBy:String(row.created_by??""),agencyId:row.agency_id?String(row.agency_id):null,submittedAt:row.submitted_at?String(row.submitted_at):null};}
function response(e:unknown){const x=e instanceof ApiError?e:new ApiError(e instanceof Error?e.message:"De verkooporderbewerking is mislukt.");return NextResponse.json({error:x.message},{status:x.status});}
export async function GET(_:Request,{params}:{params:Promise<{id:string}>}){try{const {id}=await params;const {supabase,organizationId,isAgent,agencyId}=await context();let query=supabase.from("sales_orders").select("*, sales_order_lines(*)").eq("organization_id",organizationId).eq("id",id);if(isAgent)query=query.eq("agency_id",agencyId);const {data,error}=await query.maybeSingle();if(error)throw new ApiError(error.message);if(!data)throw new ApiError("Verkooporder niet gevonden.",404);return NextResponse.json(order(data as Row));}catch(e){return response(e);}}
export async function PUT(request:Request,{params}:{params:Promise<{id:string}>}){try{
  const {id}=await params;
  const input=await request.json() as Row;
  const lines=Array.isArray(input.lines)?input.lines as Row[]:[];
  const {supabase,organizationId,isAgent,agencyId}=await context();

  const { data: existingOrder } = await supabase
    .from("sales_orders")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("id", id)
    .maybeSingle();

  if (!existingOrder) throw new ApiError("Verkooporder niet gevonden.", 404);

  const previousStatus = String(existingOrder?.status ?? "");

  // Een agent mag alleen het eigen concept wijzigen zolang het nog niet is
  // klaargezet voor bevestiging, en kan de status niet veranderen.
  if (isAgent) {
    if (String(existingOrder.agency_id ?? "") !== String(agencyId ?? "")) {
      throw new ApiError("Verkooporder niet gevonden.", 404);
    }
    if (previousStatus !== "Concept" || existingOrder.submitted_at) {
      throw new ApiError("Deze order is klaargezet voor bevestiging en kan niet meer worden gewijzigd.", 400);
    }
    input.status = "Concept";
  }

  const nextStatus = String(input.status ?? "Concept");
  const isConfirming = previousStatus === "Concept" && nextStatus === "Bevestigd";
  const isCancelling = previousStatus !== "Geannuleerd" && nextStatus === "Geannuleerd";
  // Een bevestigde order mag worden aangevuld of aangepast zolang er nog
  // niets gereedgemeld of verzonden is. Reserveringen worden dan bijgewerkt
  // en de order krijgt de melding dat de bevestiging opnieuw moet.
  const isEditingConfirmed =
    ["Bevestigd", "Gereserveerd"].includes(previousStatus) &&
    nextStatus === previousStatus;
  let stockLocationId = "";

  if (isConfirming || isCancelling || isEditingConfirmed) {
    const location = await getDefaultStockLocation(organizationId);
    stockLocationId = location.id;
  }

  const subtotalBefore = lines.reduce((t,l)=>t+num(l.quantity)*num(l.unitPrice),0);
  const discount = lines.reduce((t,l)=>t+num(l.quantity)*num(l.unitPrice)*num(l.discountPercentage)/100,0);
  const subtotal = subtotalBefore-discount;
  const updatedAt = new Date().toISOString();

  const existingLinesInput = lines.filter((l) => l.id);
  const newLinesInput = lines.filter((l) => !l.id);
  const existingLineIds = existingLinesInput.map((l) => String(l.id));

  // One query for every existing line's current DB state, instead of one
  // SELECT per line — this is the single biggest win for large orders.
  const { data: currentLinesData, error: currentLinesError } =
    existingLineIds.length > 0
      ? await supabase
          .from("sales_order_lines")
          .select("id, sales_order_id, variant_id, quantity, delivered_quantity, reserved_quantity, profile")
          .eq("organization_id", organizationId)
          .in("id", existingLineIds)
      : { data: [], error: null };

  if (currentLinesError) throw new ApiError(currentLinesError.message);

  const currentById = new Map(
    (currentLinesData ?? []).map((row) => [String(row.id), row]),
  );

  const linesChanged =
    newLinesInput.some((l) => num(l.quantity) > 0) ||
    existingLinesInput.some((l) => {
      const current = currentById.get(String(l.id));
      return current !== undefined && num(current.quantity) !== num(l.quantity);
    });

  const previousProfile = rec(existingOrder?.profile);
  const changedAfterConfirmationAt =
    isEditingConfirmed && linesChanged
      ? updatedAt
      : "changedAfterConfirmationAt" in input
        ? input.changedAfterConfirmationAt ?? null
        : previousProfile.changedAfterConfirmationAt ?? null;

  const {error}=await supabase.from("sales_orders").update({status:nextStatus,requested_delivery_date:String(input.requestedDeliveryDate??"")||null,notes:String(input.notes??"")||null,subtotal,vat:subtotal*.21,total:subtotal*1.21,profile:{...input,changedAfterConfirmationAt,updatedAt},updated_at:updatedAt}).eq("organization_id",organizationId).eq("id",id);
  if(error)throw new ApiError(error.message);

  // Bij een verlaagd aantal op een bevestigde order geven we de
  // reservering boven het nieuwe aantal vrij.
  const reservedByLine = new Map<string, number>();

  if (isEditingConfirmed) {
    const releases = existingLinesInput.flatMap((l) => {
      const current = currentById.get(String(l.id));
      if (!current) return [];

      const reserved = num(current.reserved_quantity);
      const maxReserved = Math.max(
        0,
        num(l.quantity) - num(current.delivered_quantity),
      );
      const keep = Math.min(reserved, maxReserved);
      reservedByLine.set(String(l.id), keep);

      return reserved > keep
        ? [{ variantId: String(current.variant_id), quantity: reserved - keep }]
        : [];
    });

    await releaseBatch(supabase, organizationId, stockLocationId, releases);
  }

  if (isCancelling) {
    const releases = existingLinesInput.map((l) => {
      const current = currentById.get(String(l.id));
      return {
        variantId: current ? String(current.variant_id) : "",
        quantity: current ? num(current.reserved_quantity) : 0,
      };
    });

    await releaseBatch(supabase, organizationId, stockLocationId, releases);
  }

  const lineUpserts = existingLinesInput.map((l) => {
    const current = currentById.get(String(l.id));
    const existingProfile = rec(current?.profile);
    const quantityChanged =
      current !== undefined &&
      current !== null &&
      num(current.quantity) !== num(l.quantity);

    const mergedProfile: Row = { ...existingProfile, ...l };
    if (quantityChanged) delete mergedProfile.productionNote;

    return {
      id: String(l.id),
      organization_id: organizationId,
      sales_order_id: current ? current.sales_order_id : id,
      variant_id: current ? current.variant_id : String(l.variantId ?? ""),
      quantity: num(l.quantity),
      delivered_quantity: num(l.deliveredQuantity),
      // Cancelling zeroes reservations via releaseBatch above and the
      // client already sends 0 here; any other save keeps the client's
      // value as before.
      reserved_quantity:
        reservedByLine.get(String(l.id)) ?? num(l.reservedQuantity),
      unit_price: num(l.unitPrice),
      discount_percentage: num(l.discountPercentage),
      line_total: num(l.quantity)*num(l.unitPrice)*(1-num(l.discountPercentage)/100),
      profile: mergedProfile,
    };
  });

  if (lineUpserts.length > 0) {
    const { error: upsertError } = await supabase
      .from("sales_order_lines")
      .upsert(lineUpserts);
    if (upsertError) throw new ApiError(upsertError.message);
  }

  if (newLinesInput.length > 0) {
    const inserts = newLinesInput.map((l) => {
      const variantId = String(l.variantId ?? "");
      if (!variantId) {
        throw new ApiError("Nieuwe orderregel heeft geen variant.",400);
      }

      return {
        organization_id: organizationId,
        sales_order_id: id,
        variant_id: variantId,
        quantity:num(l.quantity),
        delivered_quantity:0,
        reserved_quantity:0,
        unit_price:num(l.unitPrice),
        discount_percentage:num(l.discountPercentage),
        line_total:num(l.quantity)*num(l.unitPrice)*(1-num(l.discountPercentage)/100),
        profile:l,
      };
    });

    const { error: insertError } = await supabase
      .from("sales_order_lines")
      .insert(inserts);
    if(insertError) throw new ApiError(insertError.message);
  }

  if (isConfirming || isEditingConfirmed) {
    await reserveBatchForOrder(supabase, organizationId, stockLocationId, id);
  }

  const {data,error:readError}=await supabase.from("sales_orders").select("*, sales_order_lines(*)").eq("id",id).single();if(readError)throw new ApiError(readError.message);return NextResponse.json(order(data as Row));}catch(e){return response(e);}}
export async function DELETE(_:Request,{params}:{params:Promise<{id:string}>}){try{const {id}=await params;const {supabase,organizationId,isAgent}=await context();if(isAgent)throw new ApiError("Een agent kan geen orders verwijderen.",403);const {data}=await supabase.from("sales_orders").select("status").eq("organization_id",organizationId).eq("id",id).maybeSingle();if(!data)throw new ApiError("Verkooporder niet gevonden.",404);if(data.status!=="Concept"&&data.status!=="Geannuleerd")throw new ApiError("Annuleer de order eerst; daarna kun je hem verwijderen.",400);
// Alleen verwijderen als er niets aan hangt: geen leveringen, facturen of geleverde aantallen.
const [{data:deliveries,error:deliveryError},{data:invoices,error:invoiceError},{data:lines,error:lineError}]=await Promise.all([supabase.from("sales_deliveries").select("id").eq("organization_id",organizationId).eq("sales_order_id",id).limit(1),supabase.from("invoices").select("id").eq("organization_id",organizationId).eq("sales_order_id",id).limit(1),supabase.from("sales_order_lines").select("delivered_quantity").eq("organization_id",organizationId).eq("sales_order_id",id)]);
if(deliveryError||invoiceError||lineError)throw new ApiError((deliveryError??invoiceError??lineError)!.message);
if((deliveries??[]).length||(invoices??[]).length||(lines??[]).some((line)=>Number(line.delivered_quantity)>0))throw new ApiError("Deze order heeft al een levering of factuur en kan niet worden verwijderd.",400);const {data:deleted,error}=await supabase.from("sales_orders").delete().eq("organization_id",organizationId).eq("id",id).select("id");if(error)throw new ApiError(error.message);
// Niets verwijderd zonder foutmelding: de database staat het deze gebruiker niet toe.
if(!(deleted??[]).length)throw new ApiError("Alleen een eigenaar of beheerder kan orders verwijderen.",403);
return NextResponse.json({ok:true});}catch(e){return response(e);}}
