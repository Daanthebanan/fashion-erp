"use client";

import { userCanEdit } from "@/lib/access-client";
import { sharedStateWriteAreas } from "@/lib/auth/rights";

type SharedStateItem = {
  key?: string;
  value?: string;
};

/** Een wijziging is niet opgeslagen; het scherm toont dan een melding. */
export const sharedStateRefusedEvent = "stitch-shared-state-refused";

/** Toont de melding dat een wijziging niet is opgeslagen. */
export function reportRefusedSave(status?: number) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(sharedStateRefusedEvent, {
      detail: status === 403
        ? "Je hebt geen rechten om dit te wijzigen. De wijziging is niet opgeslagen."
        : "Opslaan is niet gelukt. Vernieuw de pagina en probeer het opnieuw.",
    }),
  );
}

const cache = new Map<string, string>();

function parseResponseError(body: unknown, fallback: string) {
  if (body && typeof body === "object" && "error" in body) {
    return String((body as { error?: unknown }).error ?? fallback);
  }
  return fallback;
}

let pendingItems: Promise<SharedStateItem[]> | null = null;

async function requestSharedStateItems(): Promise<SharedStateItem[]> {
  const response = await fetch("/api/shared-state", {
    method: "GET",
    cache: "no-store",
    credentials: "same-origin",
  });

  const body = (await response.json().catch(() => null)) as
    | { items?: SharedStateItem[]; error?: string }
    | null;

  if (!response.ok) {
    throw new Error(
      parseResponseError(body, "Centrale bedrijfsdata kon niet worden geladen."),
    );
  }

  return body?.items ?? [];
}

/**
 * Alle gedeelde bedrijfsdata. Wie dit tegelijk vraagt, deelt één verzoek; na
 * afloop haalt een volgende vraag de gegevens opnieuw op.
 */
export function loadSharedStateItems() {
  pendingItems ??= requestSharedStateItems().finally(() => {
    pendingItems = null;
  });
  return pendingItems;
}

export async function hydrateSharedState(keys: readonly string[]) {
  const requested = new Set(keys);
  for (const item of await loadSharedStateItems()) {
    if (
      typeof item.key === "string" &&
      typeof item.value === "string" &&
      requested.has(item.key)
    ) {
      cache.set(item.key, item.value);
    }
  }
}

export function getSharedStateValue<T>(key: string, fallback: T): T {
  const raw = cache.get(key);
  if (raw === undefined) return fallback;

  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * `automatic`: de app slaat dit zelf op, zonder dat iemand iets wijzigt (een
 * kopie of een aanvulling bij het laden). Wie hier geen rechten voor heeft,
 * houdt het dan alleen in het eigen scherm. Anders zou iemand die een lijst
 * niet mag zien, hem met een lege lijst overschrijven.
 */
export function setSharedStateValue<T>(
  key: string,
  value: T,
  options: { automatic?: boolean } = {},
) {
  const serialized = JSON.stringify(value);
  cache.set(key, serialized);

  if (options.automatic && !userCanEdit(...sharedStateWriteAreas(key))) return;

  void fetch("/api/shared-state", {
    method: "PUT",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key, value: serialized }),
  })
    .then(async (response) => {
      if (response.ok) return;
      const body = (await response.json().catch(() => null)) as unknown;
      reportRefusedSave(response.status);
      throw new Error(
        parseResponseError(body, `Opslaan van ${key} is mislukt.`),
      );
    })
    .catch((error) => {
      console.error("Centrale bedrijfsdata kon niet worden opgeslagen.", error);
    });
}

export function removeSharedStateValue(key: string) {
  cache.delete(key);

  void fetch("/api/shared-state", {
    method: "DELETE",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key }),
  }).catch((error) => {
    console.error("Centrale bedrijfsdata kon niet worden verwijderd.", error);
  });
}
