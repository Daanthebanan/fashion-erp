"use client";

/**
 * Winkelmand van de klantomgeving, in de browser (per bedrijf). Alleen wat
 * de klant gekozen heeft; prijzen en beschikbaarheid bepaalt de server pas
 * bij het plaatsen opnieuw.
 */

export type CartLine = {
  variantId: string;
  productId: string;
  code: string;
  name: string;
  color: string;
  size: string;
  quantity: number;
  /** Prijs per stuk na klantkorting, zoals getoond (ter indicatie). */
  price: number;
  imageUrl: string;
};

const key = (organizationId: string) => `stitch-portal-cart-${organizationId}`;
const listeners = new Set<() => void>();

export function readCart(organizationId: string): CartLine[] {
  if (typeof window === "undefined") return [];
  try {
    const value = JSON.parse(window.localStorage.getItem(key(organizationId)) ?? "[]");
    return Array.isArray(value) ? (value as CartLine[]) : [];
  } catch {
    return [];
  }
}

export function writeCart(organizationId: string, lines: CartLine[]) {
  window.localStorage.setItem(
    key(organizationId),
    JSON.stringify(lines.filter((line) => line.quantity > 0)),
  );
  listeners.forEach((listener) => listener());
}

export function addToCart(organizationId: string, additions: CartLine[]) {
  const current = readCart(organizationId);
  for (const addition of additions) {
    const existing = current.find((line) => line.variantId === addition.variantId);
    if (existing) existing.quantity += addition.quantity;
    else current.push({ ...addition });
  }
  writeCart(organizationId, current);
}

export function clearCart(organizationId: string) {
  writeCart(organizationId, []);
}

export function subscribeCart(listener: () => void) {
  listeners.add(listener);
  const onStorage = () => listener();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}
