/**
 * Prijsberekening voor verkooporders. Deze code heeft geen browser- of
 * servervoorkeur: de browser (ordervenster) en de server (API, straks de
 * klantomgeving) rekenen hiermee precies hetzelfde uit.
 *
 * Volgorde (de eerste die past, wint):
 * 1. prijsafspraak voor de klant, daarna voor de prijslijst (staffel, variant)
 * 2. promotie
 * 3. prijslijst met een opslag/korting, over de toekomstprijs of artikelprijs
 * 4. toekomstprijs
 * 5. artikelprijs
 */

export type PriceList = {
  id: string;
  code: string;
  name: string;
  adjustmentPercentage: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type PriceAgreement = {
  id: string;
  priceListId: string;
  customerId: string;
  productId: string;
  variantId: string;
  minQuantity: number;
  unitPrice: number;
  validFrom: string;
  validUntil: string;
  createdAt: string;
  updatedAt: string;
};

export type ScheduledArticlePrice = {
  id: string;
  productId: string;
  variantId: string;
  salesPrice: number;
  recommendedRetailPrice: number;
  validFrom: string;
  validUntil: string;
  note: string;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

export type PricingPromotion = {
  id: string;
  name: string;
  productId: string;
  variantId: string;
  customerId: string;
  priceListId: string;
  discountPercentage: number;
  fixedPrice: number;
  validFrom: string;
  validUntil: string;
  priority: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type PricingData = {
  priceLists: PriceList[];
  agreements: PriceAgreement[];
  scheduledPrices: ScheduledArticlePrice[];
  promotions: PricingPromotion[];
};

export type ResolvedSalesPrice = {
  unitPrice: number;
  source:
    | "customer-agreement"
    | "price-list-agreement"
    | "price-list-adjustment"
    | "scheduled-price"
    | "promotion"
    | "article";
  sourceLabel: string;
  agreementId: string;
};

export type ResolvedScheduledPrice = {
  salesPrice: number;
  recommendedRetailPrice: number;
  scheduleId: string;
  sourceLabel: string;
};

export type SalesPriceInput = {
  basePrice: number;
  customerId: string;
  priceListId: string;
  productId: string;
  variantId: string;
  quantity: number;
  orderDate?: string;
};

/** Zichtbaar wanneer er nog nooit prijslijsten zijn opgeslagen. */
export const defaultPriceLists: PriceList[] = [
  {
    id: "price-list-standard",
    code: "STD",
    name: "Standaard verkoopprijzen",
    adjustmentPercentage: 0,
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "price-list-partner",
    code: "PRT",
    name: "Partnerprijzen",
    adjustmentPercentage: -5,
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
];

export function safeMoney(value: number) {
  return Math.round(Math.max(0, Number(value) || 0) * 100) / 100;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function inPeriod(item: { validFrom: string; validUntil: string }, date: string) {
  if (item.validFrom && date < item.validFrom) return false;
  if (item.validUntil && date > item.validUntil) return false;
  return true;
}

export function resolveScheduledPrice(
  scheduledPrices: ScheduledArticlePrice[],
  input: { productId: string; variantId?: string; date?: string },
): ResolvedScheduledPrice | null {
  const date = input.date || today();

  const selected = scheduledPrices
    .filter((item) => {
      if (item.productId !== input.productId) return false;
      if (item.variantId && item.variantId !== (input.variantId || "")) {
        return false;
      }
      return item.isActive && inPeriod(item, date);
    })
    .sort((first, second) => {
      const firstVariant = first.variantId ? 1 : 0;
      const secondVariant = second.variantId ? 1 : 0;
      if (firstVariant !== secondVariant) return secondVariant - firstVariant;
      return second.validFrom.localeCompare(first.validFrom);
    })[0];

  if (!selected) return null;

  return {
    salesPrice: selected.salesPrice,
    recommendedRetailPrice: selected.recommendedRetailPrice,
    scheduleId: selected.id,
    sourceLabel: selected.variantId
      ? `Toekomstprijs variant vanaf ${selected.validFrom}`
      : `Toekomstprijs artikel vanaf ${selected.validFrom}`,
  };
}

export function resolvePromotionPrice(
  promotions: PricingPromotion[],
  input: {
    productId: string;
    variantId: string;
    customerId: string;
    priceListId: string;
    date: string;
    basePrice: number;
  },
) {
  const promotion = promotions
    .filter((item) => {
      if (!item.isActive) return false;
      if (item.productId && item.productId !== input.productId) return false;
      if (item.variantId && item.variantId !== input.variantId) return false;
      if (item.customerId && item.customerId !== input.customerId) return false;
      if (item.priceListId && item.priceListId !== input.priceListId) return false;
      return inPeriod(item, input.date);
    })
    .sort((first, second) => second.priority - first.priority)[0];

  if (!promotion) return null;

  const unitPrice =
    promotion.fixedPrice > 0
      ? promotion.fixedPrice
      : input.basePrice * (1 - promotion.discountPercentage / 100);

  return {
    unitPrice: Math.round(Math.max(0, unitPrice) * 100) / 100,
    promotionId: promotion.id,
    sourceLabel: `Promotie: ${promotion.name}`,
  };
}

export function resolveSalesPriceWith(
  data: PricingData,
  input: SalesPriceInput,
): ResolvedSalesPrice {
  const orderDate = input.orderDate || today();
  const quantity = Math.max(1, Number(input.quantity) || 1);

  const agreement = data.agreements
    .filter((item) => {
      if (item.productId !== input.productId) return false;
      if (item.variantId && item.variantId !== input.variantId) return false;
      if (item.minQuantity > quantity) return false;
      if (!inPeriod(item, orderDate)) return false;

      const customerMatch = item.customerId === input.customerId;
      const listMatch = !item.customerId && item.priceListId === input.priceListId;
      return customerMatch || listMatch;
    })
    .sort((first, second) => {
      const firstCustomer = first.customerId ? 1 : 0;
      const secondCustomer = second.customerId ? 1 : 0;
      if (firstCustomer !== secondCustomer) return secondCustomer - firstCustomer;

      const firstVariant = first.variantId ? 1 : 0;
      const secondVariant = second.variantId ? 1 : 0;
      if (firstVariant !== secondVariant) return secondVariant - firstVariant;

      return second.minQuantity - first.minQuantity;
    })[0];

  if (agreement) {
    return {
      unitPrice: safeMoney(agreement.unitPrice),
      source: agreement.customerId ? "customer-agreement" : "price-list-agreement",
      sourceLabel: agreement.customerId
        ? `Klantprijs vanaf ${agreement.minQuantity} stuks`
        : `Prijslijststaffel vanaf ${agreement.minQuantity} stuks`,
      agreementId: agreement.id,
    };
  }

  const promotion = resolvePromotionPrice(data.promotions, {
    productId: input.productId,
    variantId: input.variantId,
    customerId: input.customerId,
    priceListId: input.priceListId,
    date: orderDate,
    basePrice: input.basePrice,
  });

  if (promotion) {
    return {
      unitPrice: promotion.unitPrice,
      source: "promotion",
      sourceLabel: promotion.sourceLabel,
      agreementId: promotion.promotionId,
    };
  }

  const scheduledPrice = resolveScheduledPrice(data.scheduledPrices, {
    productId: input.productId,
    variantId: input.variantId,
    date: orderDate,
  });

  const effectiveBasePrice = scheduledPrice?.salesPrice ?? input.basePrice;
  const priceList = data.priceLists.find((item) => item.id === input.priceListId);

  if (priceList && priceList.adjustmentPercentage !== 0) {
    const percentage = priceList.adjustmentPercentage.toLocaleString("nl-NL");
    return {
      unitPrice: safeMoney(
        effectiveBasePrice * (1 + priceList.adjustmentPercentage / 100),
      ),
      source: "price-list-adjustment",
      sourceLabel: scheduledPrice
        ? `${scheduledPrice.sourceLabel} + ${priceList.name} (${percentage}%)`
        : `${priceList.name} (${percentage}%)`,
      agreementId: scheduledPrice?.scheduleId ?? "",
    };
  }

  if (scheduledPrice) {
    return {
      unitPrice: safeMoney(scheduledPrice.salesPrice),
      source: "scheduled-price",
      sourceLabel: scheduledPrice.sourceLabel,
      agreementId: scheduledPrice.scheduleId,
    };
  }

  return {
    unitPrice: safeMoney(input.basePrice),
    source: "article",
    sourceLabel: "Standaard artikelprijs",
    agreementId: "",
  };
}
