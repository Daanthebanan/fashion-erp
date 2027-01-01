"use client";

import {
  getPricingCollection,
  removePricingItem,
  upsertPricingItem,
} from "@/lib/pricing/client-store";
import { resolvePromotionPrice, type PricingPromotion } from "@/lib/pricing/resolve";

export type { PricingPromotion };

function now() {
  return new Date().toISOString();
}

function id() {
  return `promotion-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function getPricingPromotions(): PricingPromotion[] {
  return (getPricingCollection("promotions") ?? []).map((item) => ({
    ...item,
    discountPercentage: Number(item.discountPercentage) || 0,
    fixedPrice: Number(item.fixedPrice) || 0,
    priority: Number(item.priority) || 0,
    isActive: item.isActive !== false,
  }));
}

export function createPricingPromotion(
  input: Omit<PricingPromotion, "id" | "createdAt" | "updatedAt">,
) {
  const timestamp = now();
  const item: PricingPromotion = {
    ...input,
    id: id(),
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  upsertPricingItem("promotions", item, "start");
  return item;
}

export function deletePricingPromotion(idValue: string) {
  removePricingItem("promotions", idValue);
}

export function resolvePromotion(input: {
  productId: string;
  variantId: string;
  customerId: string;
  priceListId: string;
  date: string;
  basePrice: number;
}) {
  return resolvePromotionPrice(getPricingPromotions(), input);
}
