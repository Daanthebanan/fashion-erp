"use client";

import { reportRefusedSave } from "@/lib/shared-state-client";
import type { PricingData } from "@/lib/pricing/resolve";

/**
 * Prijsgegevens in de browser. Bij het opstarten laadt Stitch ze eenmalig
 * via /api/pricing; daarna werken de schermen direct met deze kopie en gaat
 * elke wijziging op de achtergrond naar de database (zoals eerder bij de
 * gedeelde bedrijfsdata).
 */

type CollectionKey = keyof PricingData;

const apiName: Record<CollectionKey, string> = {
  priceLists: "price-lists",
  agreements: "price-agreements",
  scheduledPrices: "scheduled-prices",
  promotions: "promotions",
};

let data: PricingData | null = null;
let pending: Promise<void> | null = null;

export function isPricingLoaded() {
  return data !== null;
}

export async function hydratePricing() {
  pending ??= (async () => {
    const response = await fetch("/api/pricing", {
      cache: "no-store",
      credentials: "same-origin",
    });
    const body = (await response.json().catch(() => null)) as
      | (PricingData & { error?: string })
      | null;

    if (!response.ok || !body) {
      throw new Error(body?.error ?? "Prijzen konden niet worden geladen.");
    }

    data = {
      priceLists: body.priceLists ?? [],
      agreements: body.agreements ?? [],
      scheduledPrices: body.scheduledPrices ?? [],
      promotions: body.promotions ?? [],
    };
  })().finally(() => {
    pending = null;
  });

  return pending;
}

/** null = nog niet geladen (bijvoorbeeld voor een agent). */
export function getPricingCollection<K extends CollectionKey>(key: K): PricingData[K] | null {
  return data ? data[key] : null;
}

function report(action: string, error: unknown) {
  console.error(`Prijsgegevens ${action} is mislukt.`, error);
}

async function send(url: string, init: RequestInit) {
  const response = await fetch(url, { credentials: "same-origin", ...init });
  if (response.ok) return;
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  reportRefusedSave(response.status);
  throw new Error(body?.error ?? `Fout ${response.status}`);
}

/** Eén regel toevoegen of wijzigen; `position` bepaalt waar een nieuwe regel komt. */
export function upsertPricingItem<K extends CollectionKey>(
  key: K,
  item: PricingData[K][number],
  position: "start" | "end" = "end",
) {
  const current = (data?.[key] ?? []) as PricingData[K][number][];
  const exists = current.some((entry) => entry.id === item.id);
  const next = exists
    ? current.map((entry) => (entry.id === item.id ? item : entry))
    : position === "start"
      ? [item, ...current]
      : [...current, item];

  data = {
    ...(data ?? { priceLists: [], agreements: [], scheduledPrices: [], promotions: [] }),
    [key]: next,
  } as PricingData;

  void send(`/api/pricing/${apiName[key]}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(item),
  }).catch((error) => report("opslaan", error));
}

export function removePricingItem(key: CollectionKey, id: string) {
  if (data) {
    data = {
      ...data,
      [key]: (data[key] as { id: string }[]).filter((entry) => entry.id !== id),
    } as PricingData;
  }

  void send(`/api/pricing/${apiName[key]}/${encodeURIComponent(id)}`, {
    method: "DELETE",
  }).catch((error) => report("verwijderen", error));
}
