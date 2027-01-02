export const organizationRoles = [
  "owner",
  "admin",
  "sales",
  "purchasing",
  "warehouse",
  "finance",
  "read_only",
  "agent",
] as const;

export type OrganizationRole =
  (typeof organizationRoles)[number];

export const roleLabels: Record<OrganizationRole, string> = {
  owner: "Eigenaar",
  admin: "Administrator",
  sales: "Verkoop",
  purchasing: "Inkoop",
  warehouse: "Magazijn",
  finance: "Finance",
  read_only: "Alleen lezen",
  agent: "Agent / vertegenwoordiger",
};

export const roleDescriptions: Record<OrganizationRole, string> = {
  owner: "Alles, inclusief gebruikers en instellingen.",
  admin: "Alles, inclusief gebruikers en instellingen.",
  sales: "Orders, klanten en retouren bewerken. Producten en voorraad bekijken.",
  purchasing: "Inkoop, producten en AI Studio bewerken. Verkoop en voorraad bekijken.",
  warehouse: "Voorraad, ontvangsten en leveringen bewerken. Verkoop, inkoop en producten bekijken.",
  finance: "Facturen en debiteuren bewerken. Verkoop, inkoop en rapportages bekijken.",
  read_only: "Kan alles bekijken, niets wijzigen.",
  agent: "Alleen eigen orders en klanten van het agentschap, en beschikbaarheid zonder prijzen. Een geplaatste order is direct bevestigd; wijzigen gaat via de binnendienst.",
};
