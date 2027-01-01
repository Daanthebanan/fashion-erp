import type { ListTab } from "./index";

/** Tabs bovenaan de lijstschermen, per onderdeel. */
function tabs(items: [string, string, string][], active: string): ListTab[] {
  return items.map(([key, label, href]) => ({ label, href, active: key === active }));
}

export const purchaseTabs = (active: string) =>
  tabs(
    [
      ["lijst", "Inkooporders", "/inkoop"],
      ["behoefte", "Inkoopbehoefte", "/inkoop/behoefte"],
      ["totaal", "Totaaloverzicht", "/inkoop/totaal"],
      ["otb", "Open-to-buy", "/inkoop/otb"],
      ["ontvangsten", "Ontvangsten", "/inkoop/ontvangsten"],
      ["leveranciers", "Leveranciers", "/leveranciers"],
      ["productie", "Productie", "/productie"],
    ],
    active,
  );

export const financeTabs = (active: string) =>
  tabs(
    [
      ["facturen", "Facturen", "/facturen"],
      ["creditfacturen", "Creditfacturen", "/creditfacturen"],
      ["debiteuren", "Debiteuren", "/debiteuren"],
    ],
    active,
  );

export const salesTabs = (active: string) =>
  tabs(
    [
      ["orders", "Orders", "/verkoop"],
      ["retouren", "Retouren", "/retouren"],
      ["klanten", "Klanten", "/klanten"],
    ],
    active,
  );

export const warehouseTabs = (active: string) =>
  tabs(
    [
      ["voorraad", "Voorraadoverzicht", "/voorraad"],
      ["picklijsten", "Picklijsten", "/warehouse/picklijsten"],
      ["put-away", "Put-away", "/warehouse/put-away"],
      ["tellingen", "Tellingen", "/warehouse/tellingen"],
      ["locaties", "Locaties", "/warehouse/locaties"],
    ],
    active,
  );

export const productTabs = (active: string) =>
  tabs(
    [
      ["artikelen", "Artikelen", "/artikelen"],
      ["collecties", "Collecties", "/collecties"],
    ],
    active,
  );
