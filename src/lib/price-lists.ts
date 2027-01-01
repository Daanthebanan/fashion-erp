"use client";

import {
  getPricingCollection,
  removePricingItem,
  upsertPricingItem,
} from "@/lib/pricing/client-store";
import {
  defaultPriceLists,
  resolveSalesPriceWith,
  safeMoney,
  type PriceAgreement,
  type PriceList,
  type ResolvedSalesPrice,
  type SalesPriceInput,
} from "@/lib/pricing/resolve";
import { getScheduledArticlePrices } from "@/lib/scheduled-prices";
import { getPricingPromotions } from "@/lib/pricing-promotions";

export type { PriceAgreement, PriceList, ResolvedSalesPrice };
export { defaultPriceLists };

function now() {
  return new Date().toISOString();
}

function id(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Zolang de prijzen niet geladen zijn (bijvoorbeeld voor een agent) gelden de standaardlijsten. */
export function getPriceLists(): PriceList[] {
  return (getPricingCollection("priceLists") ?? defaultPriceLists).map((item) => ({
    ...item,
    adjustmentPercentage: Number(item.adjustmentPercentage) || 0,
    isActive: item.isActive !== false,
  }));
}

export function createPriceList(input: Pick<PriceList, "code" | "name" | "adjustmentPercentage">) {
  const timestamp = now();
  const item: PriceList = {
    id: id("price-list"),
    code: input.code.trim().toUpperCase(),
    name: input.name.trim(),
    adjustmentPercentage: Number(input.adjustmentPercentage) || 0,
    isActive: true,
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  upsertPricingItem("priceLists", item, "end");
  return item;
}

export function updatePriceList(idValue: string, changes: Partial<PriceList>) {
  const current = getPriceLists().find((item) => item.id === idValue);
  if (!current) return null;

  const item: PriceList = { ...current, ...changes, id: idValue, updatedAt: now() };
  upsertPricingItem("priceLists", item);
  return item;
}

export function getPriceAgreements(): PriceAgreement[] {
  return (getPricingCollection("agreements") ?? []).map((item) => ({
    ...item,
    customerId: item.customerId || "",
    variantId: item.variantId || "",
    minQuantity: Math.max(1, Number(item.minQuantity) || 1),
    unitPrice: safeMoney(item.unitPrice),
    validFrom: item.validFrom || "",
    validUntil: item.validUntil || "",
  }));
}

export function createPriceAgreement(
  input: Omit<PriceAgreement, "id" | "createdAt" | "updatedAt">,
) {
  const timestamp = now();
  const item: PriceAgreement = {
    ...input,
    id: id("price-agreement"),
    minQuantity: Math.max(1, Number(input.minQuantity) || 1),
    unitPrice: safeMoney(input.unitPrice),
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  upsertPricingItem("agreements", item, "end");
  return item;
}

export function deletePriceAgreement(idValue: string) {
  removePricingItem("agreements", idValue);
}

export function resolveSalesPrice(input: SalesPriceInput): ResolvedSalesPrice {
  return resolveSalesPriceWith(
    {
      priceLists: getPriceLists(),
      agreements: getPriceAgreements(),
      scheduledPrices: getScheduledArticlePrices(),
      promotions: getPricingPromotions(),
    },
    input,
  );
}
