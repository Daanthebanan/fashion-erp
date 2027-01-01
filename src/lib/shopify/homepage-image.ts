import "server-only";

import { unstable_cache } from "next/cache";
import { getShopifyConfig, shopifyGraphQL } from "@/lib/shopify/client";

type ThemeQuery = {
  themes: {
    nodes: {
      files: { nodes: { body?: { content?: string } }[] };
    }[];
  };
};

/** De eerste afbeelding (shopify://shop_images/...) in een sectie of blok. */
function firstImage(value: unknown): string | null {
  if (typeof value === "string") {
    return value.startsWith("shopify://shop_images/") ? value : null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = firstImage(item);
      if (found) return found;
    }
    return null;
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (record.disabled === true) return null;
    // Eerst de eigen instellingen, daarna de blokken in hun volgorde.
    const settingsImage = firstImage(record.settings);
    if (settingsImage) return settingsImage;
    const blocks = record.blocks as Record<string, unknown> | undefined;
    const order = Array.isArray(record.block_order) ? (record.block_order as string[]) : [];
    if (blocks) {
      for (const key of order.length ? order : Object.keys(blocks)) {
        const found = firstImage(blocks[key]);
        if (found) return found;
      }
    }
    if (!("settings" in record) && !("blocks" in record)) {
      for (const item of Object.values(record)) {
        const found = firstImage(item);
        if (found) return found;
      }
    }
  }
  return null;
}

async function loadHomepageImage(): Promise<string | null> {
  const config = getShopifyConfig();
  if (!config) return null;

  try {
    const data = await shopifyGraphQL<ThemeQuery>(
      config,
      `{ themes(first: 1, roles: [MAIN]) { nodes { files(filenames: ["templates/index.json"]) { nodes { body { ... on OnlineStoreThemeFileBodyText { content } } } } } } }`,
    );
    const raw = data.themes.nodes[0]?.files.nodes[0]?.body?.content ?? "";
    // Shopify zet een commentaarblok boven het JSON-bestand.
    const template = JSON.parse(raw.replace(/^\s*\/\*[\s\S]*?\*\//, "")) as {
      sections?: Record<string, unknown>;
      order?: string[];
    };

    const sections = template.sections ?? {};
    for (const key of template.order ?? Object.keys(sections)) {
      const image = firstImage(sections[key]);
      if (image) {
        const file = image.replace("shopify://shop_images/", "");
        return `https://${config.storeDomain}/cdn/shop/files/${encodeURIComponent(file)}?width=2400`;
      }
    }
    return null;
  } catch {
    // Geen toestemming (read_themes), geen thema of onleesbaar bestand:
    // dan gewoon geen achtergrondfoto.
    return null;
  }
}

/**
 * De eerste foto op de startpagina van de webshop. Wordt een uur bewaard;
 * zet je in Shopify een nieuwe foto bovenaan (nieuwe collectie), dan staat
 * die binnen een uur ook achter de klantomgeving.
 */
export const getShopifyHomepageImage = unstable_cache(loadHomepageImage, ["shopify-homepage-image"], {
  revalidate: 3600,
});
