import "server-only";

/**
 * Shopify Admin GraphQL-client voor de eigen Dev Dashboard-app.
 *
 * De app gebruikt de client credentials grant: met client ID en client secret
 * vraagt de server een toegangstoken op die 24 uur geldig is. Die token wordt
 * in het geheugen bewaard en ruim voor het verlopen vernieuwd. Er staat dus
 * nergens een vaste token.
 *
 * Omgevingsvariabelen (in .env.local en in Vercel):
 *   SHOPIFY_STORE_DOMAIN   bijvoorbeeld vzvyxj-1k.myshopify.com
 *   SHOPIFY_CLIENT_ID      uit het Dev Dashboard (Settings van de app)
 *   SHOPIFY_CLIENT_SECRET  uit het Dev Dashboard (Settings van de app)
 *   SHOPIFY_API_VERSION    optioneel, standaard 2026-10
 *   SHOPIFY_LOCATION_ID    optioneel, anders de hoofdlocatie van de winkel
 */

export const DEFAULT_API_VERSION = "2026-10";

export type ShopifyConfig = {
  storeDomain: string;
  clientId: string;
  clientSecret: string;
  apiVersion: string;
  locationId: string | null;
};

export class ShopifyError extends Error {
  constructor(
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

function normalizeDomain(value: string) {
  const trimmed = value.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!trimmed) return "";
  return trimmed.includes(".") ? trimmed : `${trimmed}.myshopify.com`;
}

export function getShopifyConfig(): ShopifyConfig | null {
  const storeDomain = normalizeDomain(process.env.SHOPIFY_STORE_DOMAIN ?? "");
  const clientId = (process.env.SHOPIFY_CLIENT_ID ?? "").trim();
  const clientSecret = (process.env.SHOPIFY_CLIENT_SECRET ?? "").trim();

  if (!storeDomain || !clientId || !clientSecret) return null;

  return {
    storeDomain,
    clientId,
    clientSecret,
    apiVersion: (process.env.SHOPIFY_API_VERSION ?? "").trim() || DEFAULT_API_VERSION,
    locationId: (process.env.SHOPIFY_LOCATION_ID ?? "").trim() || null,
  };
}

export function missingShopifyConfig(): string[] {
  return ["SHOPIFY_STORE_DOMAIN", "SHOPIFY_CLIENT_ID", "SHOPIFY_CLIENT_SECRET"].filter(
    (name) => !(process.env[name] ?? "").trim(),
  );
}

type CachedToken = { token: string; expiresAt: number; key: string };
let cachedToken: CachedToken | null = null;

async function getAccessToken(config: ShopifyConfig): Promise<string> {
  const key = `${config.storeDomain}:${config.clientId}`;
  // Vijf minuten marge voor het verlopen.
  if (cachedToken && cachedToken.key === key && cachedToken.expiresAt - 5 * 60_000 > Date.now()) {
    return cachedToken.token;
  }

  const response = await fetch(`https://${config.storeDomain}/admin/oauth/access_token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: config.clientId,
      client_secret: config.clientSecret,
    }),
    cache: "no-store",
  });

  const text = await response.text();
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(text);
  } catch {
    // Shopify geeft bij een fout soms HTML terug.
  }

  if (!response.ok || typeof body.access_token !== "string") {
    const reason =
      (typeof body.error_description === "string" && body.error_description) ||
      (typeof body.error === "string" && body.error) ||
      `HTTP ${response.status}`;
    throw new ShopifyError(
      `Shopify gaf geen toegangstoken (${reason}). Controleer of de app in de winkel is geïnstalleerd en of client ID en secret kloppen.`,
    );
  }

  const expiresIn = Number(body.expires_in ?? 86399);
  cachedToken = {
    token: body.access_token,
    expiresAt: Date.now() + expiresIn * 1000,
    key,
  };
  return cachedToken.token;
}

type GraphQLResponse<T> = {
  data?: T;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
  extensions?: {
    cost?: {
      requestedQueryCost?: number;
      throttleStatus?: { currentlyAvailable: number; restoreRate: number };
    };
  };
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function shopifyGraphQL<T>(
  config: ShopifyConfig,
  query: string,
  variables: Record<string, unknown> = {},
): Promise<T> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const token = await getAccessToken(config);
    const response = await fetch(
      `https://${config.storeDomain}/admin/api/${config.apiVersion}/graphql.json`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Access-Token": token,
        },
        body: JSON.stringify({ query, variables }),
        cache: "no-store",
      },
    );

    if (response.status === 401) {
      cachedToken = null;
      if (attempt === 0) continue;
      throw new ShopifyError("Shopify weigert de toegangstoken (401).");
    }

    if (response.status === 429 || response.status >= 500) {
      await sleep(1000 * (attempt + 1));
      continue;
    }

    const body = (await response.json()) as GraphQLResponse<T>;
    const throttled = body.errors?.some((error) => error.extensions?.code === "THROTTLED");

    if (throttled) {
      const status = body.extensions?.cost?.throttleStatus;
      const needed = body.extensions?.cost?.requestedQueryCost ?? 100;
      const wait =
        status && status.restoreRate > 0
          ? Math.ceil(((needed - status.currentlyAvailable) / status.restoreRate) * 1000)
          : 1000;
      await sleep(Math.max(500, wait));
      continue;
    }

    if (body.errors?.length) {
      throw new ShopifyError(
        `Shopify-fout: ${body.errors.map((error) => error.message).join("; ")}`,
        body.errors,
      );
    }

    if (!body.data) throw new ShopifyError("Shopify gaf een leeg antwoord.");

    // Ruim binnen het tegoed blijven bij lange reeksen aanroepen.
    const available = body.extensions?.cost?.throttleStatus?.currentlyAvailable;
    if (typeof available === "number" && available < 200) await sleep(1500);

    return body.data;
  }

  throw new ShopifyError("Shopify bleef te druk of onbereikbaar na meerdere pogingen.");
}

export type ShopifyLocation = { id: string; name: string };

export async function getShopInfo(config: ShopifyConfig) {
  const data = await shopifyGraphQL<{
    shop: { name: string; myshopifyDomain: string; currencyCode: string; taxesIncluded: boolean };
    location: ShopifyLocation | null;
    locations: { nodes: ShopifyLocation[] };
  }>(
    config,
    `query StitchShopInfo {
      shop { name myshopifyDomain currencyCode taxesIncluded }
      location { id name }
      locations(first: 20) { nodes { id name } }
    }`,
  );
  return data;
}

export async function resolveLocation(config: ShopifyConfig): Promise<ShopifyLocation> {
  const info = await getShopInfo(config);
  if (config.locationId) {
    const match = info.locations.nodes.find((location) => location.id === config.locationId);
    if (!match) {
      throw new ShopifyError(`Locatie ${config.locationId} (SHOPIFY_LOCATION_ID) bestaat niet in Shopify.`);
    }
    return match;
  }
  if (!info.location) throw new ShopifyError("Shopify heeft geen hoofdlocatie teruggegeven.");
  return info.location;
}
