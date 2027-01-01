"use client";

import {
  getPricingCollection,
  removePricingItem,
  upsertPricingItem,
} from "@/lib/pricing/client-store";
import {
  resolveScheduledPrice,
  safeMoney,
  type ResolvedScheduledPrice,
  type ScheduledArticlePrice,
} from "@/lib/pricing/resolve";

export type { ResolvedScheduledPrice, ScheduledArticlePrice };

function createId() {
  return `scheduled-price-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function now() {
  return new Date().toISOString();
}

function read(): ScheduledArticlePrice[] {
  return (getPricingCollection("scheduledPrices") ?? []).map((item) => ({
    ...item,
    variantId: item.variantId || "",
    salesPrice: safeMoney(item.salesPrice),
    recommendedRetailPrice: safeMoney(item.recommendedRetailPrice),
    validFrom: item.validFrom || "",
    validUntil: item.validUntil || "",
    note: item.note || "",
    isActive: item.isActive !== false,
    createdBy: item.createdBy || "Daan",
  }));
}

export function getScheduledArticlePrices() {
  return read().sort((first, second) => second.validFrom.localeCompare(first.validFrom));
}

export function createScheduledArticlePrice(input: {
  productId: string;
  variantId?: string;
  salesPrice: number;
  recommendedRetailPrice: number;
  validFrom: string;
  validUntil?: string;
  note?: string;
  createdBy?: string;
}) {
  const timestamp = now();

  const item: ScheduledArticlePrice = {
    id: createId(),
    productId: input.productId,
    variantId: input.variantId || "",
    salesPrice: safeMoney(input.salesPrice),
    recommendedRetailPrice: safeMoney(input.recommendedRetailPrice),
    validFrom: input.validFrom,
    validUntil: input.validUntil || "",
    note: input.note?.trim() || "",
    isActive: true,
    createdBy: input.createdBy || "Daan",
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  upsertPricingItem("scheduledPrices", item, "start");
  return item;
}

export function updateScheduledArticlePrice(id: string, changes: Partial<ScheduledArticlePrice>) {
  const current = read().find((item) => item.id === id);
  if (!current) return null;

  const item: ScheduledArticlePrice = {
    ...current,
    ...changes,
    id,
    salesPrice:
      typeof changes.salesPrice === "number" ? safeMoney(changes.salesPrice) : current.salesPrice,
    recommendedRetailPrice:
      typeof changes.recommendedRetailPrice === "number"
        ? safeMoney(changes.recommendedRetailPrice)
        : current.recommendedRetailPrice,
    updatedAt: now(),
  };

  upsertPricingItem("scheduledPrices", item);
  return item;
}

export function deleteScheduledArticlePrice(id: string) {
  removePricingItem("scheduledPrices", id);
}

export function resolveScheduledArticlePrice(input: {
  productId: string;
  variantId?: string;
  date?: string;
}): ResolvedScheduledPrice | null {
  return resolveScheduledPrice(read(), input);
}
