# Shopify-koppeling

Stitch is de bron. Shopify is een extra verkoopkanaal voor consumenten.

## Fase 1 (gebouwd): artikelen en voorraad naar Shopify

Scherm: **Instellingen > Shopify** (`/instellingen/shopify`). Alleen eigenaar en administrator.

- **Artikelen**: alle artikelen met status Actief, met varianten en een CAP.
  - Opties Kleur en Maat, SKU uit Stitch, prijs = CAP (adviesprijs incl. btw).
  - Goedgekeurde foto's uit de Mediabibliotheek. Foto's die je in Shopify zelf toevoegt blijven staan.
  - Foto per kleur: heeft een goedgekeurde foto in Stitch een kleur, dan krijgen de varianten van die kleur die foto in Shopify. Klik je in de winkel op een kleur, dan zie je die foto. De hoofdfoto van een kleur gaat voor. Zonder kleurfoto blijft de variantfoto uit Shopify staan.
  - Een nieuw product komt in Shopify als **concept**. Je controleert het en zet het zelf op actief.
  - Titel, omschrijving, handle, merk, producttype en tags worden alleen bij het aanmaken gezet; daarna mag je ze in Shopify aanpassen.
  - Varianten, SKU's, prijzen en foto's werken bij elke run bij. Een variant die niet meer in Stitch staat, verdwijnt uit Shopify.
  - Wordt een artikel in Stitch Inactief of Concept, dan zet de sync het in Shopify op concept.
  - Idempotent op SKU: via de koppeltabel, of anders door eerst in Shopify op SKU te zoeken.
- **Voorraad** naar één locatie (hoofdlocatie, of `SHOPIFY_LOCATION_ID`):
  webshopvoorraad per variant = laagste van *Open-to-buy vrij* (ingekocht − verkocht) en *vrij in magazijn* (aanwezig − gereserveerd). Geen voorverkoop.
- **Proefrun** leest Shopify maar schrijft niets. Elke run staat in het logboek (`shopify_sync_runs`).

Let op: zolang fase 2 (orders naar Stitch) er niet is, weet Stitch niets van webshoporders. Een voorraadsync zet de Shopify-voorraad dan terug op de Stitch-waarde. Pas live verkopen als fase 2 draait.

## Eigen app aanmaken in het Dev Dashboard

1. Ga in de Shopify-admin naar **Instellingen > Apps > Apps ontwikkelen** en kies **Apps bouwen in het Dev Dashboard** (of ga direct naar dev.shopify.com/dashboard).
2. Klik **Create app**, kies **Start from Dev Dashboard** en geef de app de naam `Stitch`.
3. Maak een **versie**:
   - App URL: `https://www.stitchfashionerp.com`
   - Zet *Embed app in Shopify admin* uit.
   - Scopes (Admin API): `read_products`, `write_products`, `read_inventory`, `write_inventory`, `read_locations`, `read_files`, `write_files`.
   - Klik **Release**.
4. Ga naar **Home** van de app, klik **Install app** en kies de winkel van Ophea. Keur de rechten goed.
5. Open **Settings** van de app en kopieer **Client ID** en **Client secret**.
6. Zet ze zelf in `.env.local` van Stitch (nooit in een chat plakken):

   ```
   SHOPIFY_STORE_DOMAIN=vzvyxj-1k.myshopify.com
   SHOPIFY_CLIENT_ID=...
   SHOPIFY_CLIENT_SECRET=...
   ```

   Voor de live omgeving dezelfde drie variabelen in Vercel (Settings > Environment Variables).
7. Herstart Stitch. Op Instellingen > Shopify staat dan de winkelnaam en de voorraadlocatie.

Stitch vraagt met client ID en secret zelf een toegangstoken op die 24 uur geldig is en vernieuwt die automatisch.

Controleer in Shopify bij **Instellingen > Belastingen en heffingen** dat *Alle prijzen zijn inclusief btw* aan staat: de CAP is inclusief btw.

## Database

Migratie `supabase/migrations/202612220002_shopify_sync.sql`: koppeltabellen `shopify_product_links`, `shopify_variant_links` en logboek `shopify_sync_runs`, met RLS voor eigenaar/administrator.

## Latere fases (gepland)

- Orders Shopify → Stitch via webhooks (orders/create, orders/paid, refunds/create), met HMAC-controle, idempotent op webhook-id, gelogd. Verkooporder op verzameldebiteur "Webshop consumenten", kanaal Webshop, automatische allocatie.
- Verzending via Sendcloud (labels en track & trace in Shopify); Stitch boekt de levering af via fulfillments/create.
- Omzetoverzicht per periode per btw-tarief voor Exact; facturen aan consumenten uit Shopify.
- Retouren: aanmelden en terugbetalen in Shopify, Stitch boekt administratief en zet voorraad terug na controle.
- Verkooppunten: soort klant (Winkel/Opkoper/Agent/Overig), tonen als verkooppunt, publieke naam en adres, goedkeuringslijst voor elke wijziging (ook verwijderen), metaobject `verkooppunt` in Shopify.
