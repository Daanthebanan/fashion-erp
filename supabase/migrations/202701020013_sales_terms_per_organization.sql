-- Algemene verkoopvoorwaarden per bedrijf.
--
-- Tot nu toe stonden de voorwaarden van Ophea vast in de code, ook voor
-- andere bedrijven. Nu heeft elk bedrijf een eigen tekst.
--
-- Elke wijziging is een nieuwe versie; een oude versie wordt nooit aangepast
-- of verwijderd. Een ondertekende order onthoudt zijn versie (termsVersionId
-- in het orderprofiel), zodat de orderbevestiging altijd de tekst toont waar
-- de klant mee akkoord ging.
--
-- Opnieuw uitvoeren kan geen kwaad.

begin;

create table if not exists public.sales_terms (
  id uuid primary key default gen_random_uuid(),
  version bigint generated always as identity,
  organization_id uuid not null
    references public.organizations(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 200),
  body text not null check (length(trim(body)) between 1 and 200000),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists sales_terms_latest_idx
  on public.sales_terms(organization_id, version desc);

alter table public.sales_terms enable row level security;

-- Agenten lezen mee: zij laten de klant ermee akkoord gaan.
drop policy if exists "members view sales terms" on public.sales_terms;
create policy "members view sales terms"
on public.sales_terms for select to authenticated
using (public.is_organization_member(organization_id));

drop policy if exists "admins add sales terms" on public.sales_terms;
create policy "admins add sales terms"
on public.sales_terms for insert to authenticated
with check (
  public.has_organization_role(
    organization_id, array['owner','admin']::public.organization_role[]
  )
);

-- De bestaande tekst hoort alleen bij Ophea.
insert into public.sales_terms (organization_id, title, body, created_by)
select s.organization_id, 'ALGEMENE VERKOOPVOORWAARDEN OPHEA THE LABEL', $voorwaarden$Artikel 1 Definities

1. Ophea The Label: Dooruiter Modeagenturen B.V. gevestigd aan de Hopbrouwer 2 1.10 te 5253 RE Nieuwkuijk en ingeschreven bij de Kamer van Koophandel onder nummer 50910795.

2. Koper: degene die handelt in uitoefening van een beroep of bedrijf en een Overeenkomst met Ophea The Label sluit.

3. Producten: de door Dooruiter aan Koper te leveren en of geleverde goederen die onderwerp zijn van de Overeenkomst.

4. Overeenkomst: de overkomst tussen Ophea the label en Koper betreffende de verkoop van Producten.

5. Algemene voorwaarden: onderhavige verkoopvoorwaarden die van toepassing zijn op Overeenkomsten met Kopers.

Artikel 2 Toepasselijkheid

1. Op de Overeenkomst en de door Ophea The Label gedane aanbiedingen zijn te allen tijde de Algemene Voorwaarden van toepassing.

2. De toepasselijkheid van zowel (algemene) verkoop- als (algemene) inkoopvoorwaarden van Koper wordt uitdrukkelijk uitgesloten. Voorwaarden van Koper gelden slechts indien deze door Ophea The Label uitdrukkelijk en schriftelijk zijn aanvaard.

3. Door het plaatsen van een bestelling, ofwel door het ondertekenen van de Overeenkomst, geeft Koper aan met de Algemene Voorwaarden akkoord te zijn.

4. Ophea The Label heeft het recht de Algemene Voorwaarden te wijzigen en/of aan te vullen. In het geval van een materiele wijziging zal Ophea The Label Koper tenminste een maand voordat de betreffende wijziging of aanvulling van kracht wordt, hiervan schriftelijk in kennis stellen. Tenzij Koper binnen twee weken na de datum van verzending van de schriftelijke kennisgeving door Ophea The Label bezwaar maakt, wordt Koper geacht stilzwijgend te hebben ingestemd met de wijziging of aanvulling.

Artikel 3 De Overeenkomst

1. Alle door Ophea The Label gedane aanbiedingen, zowel mondeling als schriftelijk, zijn vrijblijvend.

2. De Overeenkomst komt tot stand op het moment dat Ophea The Label het door Koper ingevulde en ondertekende orderformulier ontvangt. Ophea The Label heeft het recht om de Overeenkomst binnen vijf werkdagen na totstandkoming zonder opgave van redenen en zonder dat zij schadeplichtig wordt te annuleren.

3. Koper is gehouden al datgene te doen en te laten wat redelijkerwijs nodig en wenselijk is om een tijdige en juiste uitvoering van de Overeenkomst mogelijk te maken.

4. Koper dient Ophea The Label alle voor de (uitvoering van de) Overeenkomst benodigde gegevens te verstrekken, zowel op verzoek van Ophea The Label als wel op eigen initiatief indien Koper redelijkerwijs kan begrijpen dat de gegevens noodzakelijk zijn.

5. Indien blijkt dat de Koper versterkte gegevens onjuist of onvolledig zijn, is het Ophea The Label toegestaan haar prijzen hierop aan te passen.

Artikel 4 Levertijd

1. Als levertijd geldt de termijn die tussen partijen is overeengekomen. Indien geen levertijd is overeengekomen, moet Ophea The Label de Producten leveren binnen een naar redelijke termijn, gezien de aard van de Producten en de overige terzake doende en haar bekende omstandigheden.

2. Ophea The Label heeft het recht deelleveringen uit te voeren.

3. Ophea The Label heeft te allen tijde het recht op een naleveringstermijn van 30 dagen, ingaande op de eerste dag na afloop van de overeengekomen levertijd.

Artikel 5 Levering

1. Tenzij uitdrukkelijk anders is overeengekomen vindt levering altijd plaats “af verkoper” danwel “af fabriek”. Het risico op de Producten gaat bij levering over de koper.

2. Koper is verplicht de Producten bij eerste aanbieding in ontvangst te nemen. Indien Koper hieraan niet voldoet, worden hem alle hieruit voortvloeiende kosten (bijvoorbeeld voor opslag) in rekening gebracht.

3. Indien Koper niet voldoet aan zijn verplichtingen, zoals vermeld in het vorige lid, kunnen de Producten, indien Ophea The Label hiermee akkoord gaat, tijdelijk voor rekening en risico van Koper worden opgeslagen in een opslagruimte binnen de gemeente van levering. Ophea The Label is niet aansprakelijk voor schade aan de Producten indien deze door gebrek aan geschikte opslagruimte in het geheel niet, slechts gedeeltelijk en/of gebrekkig kunnen worden opgeslagen.

4. Ophea The Label behoudt zich het recht voor onder rembours te leveren. Ophea The Label is gerechtigd Koper de kosten van het remboursement in rekening te brengen. Indien onder rembours geleverd wordt, dient Koper bij aflevering eveneens alle openstaande facturen te betalen.

5. Enig Koper niet toekomend merk-, octrooi, handelsnaam-, model- of auteursrecht op de Producten en of andere materialen van Ophea The Label gaan niet over op Koper.

Artikel 6 Inkoopcombinaties

1. Terzake van overeenkomsten met inkoopcombinaties geldt dat te allen tijde ook het betrokken lid van de inkoopcombinatie, aan wie uiteindelijk geleverd wordt, als koper wordt aangemerkt, zodat beide partijen, de inkoopcombinatie en haar lid, hoofdelijk aansprakelijk zijn voor de nakoming van de verplichtingen uit de met Ophea The Label gesloten overeenkomst(en). Ophea The Label is dan ook gerechtigd om bij niet-betaling door de inkoopcombinatie het betrokken lid aan te spreken voor zijn verplichtingen met betrekking tot de specifiek aan hem geleverde Producten, ongeacht of het lid zijn verplichtingen jegens de inkoopcombinatie is nagekomen. De inkoopcombinatie verplicht zich het betrokken lid te wijzen op de toepasselijkheid van de Algemene Voorwaarden en meer specifiek op de toepasselijkheid van dit artikel.

Artikel 7 Prijzen en Betaling

1. Alle door Ophea The Label genoemde prijzen zijn in euro’s en exclusief omzetbelasting en alle andere aanvullende kosten, tenzij anders is aangegeven.

2. Ophea The Label is gerechtigd de overeengekomen prijzen vóór totstandkoming van de overeenkomst als bedoeld in artikel 3, alsmede vanaf drie (3) maanden daarna (voor zover de nakoming van de overeenkomst nog niet is voltooid) te wijzigen. Totdat de overeenkomst volledig is nagekomen is Ophea The Label te allen tijde bevoegd de overeengekomen prijzen te verhogen met de kosten die het gevolg zijn van overheidsmaatregelen.

3. Ter voldoen van het verschuldigde bedrag zal Ophea The Label een factuur doen toekomen.

4. Alle facturen, met uitzondering van de facturen die zien op de Korte Termijn Merken, dienen te worden betaald uiterlijk binnen dertig (30) kalenderdagen na factuurdatum zonder enig beroep op verrekening of schuldvergelijking. Facturen die zien op Korte Termijn Merken dienen te worden betaald binnen tien (10) kalenderdagen na de factuurdatum.

5. Indien Koper niet binnen dertig dagen na factuurdatum betaalt, is hij van rechtswege, zonder dat een ingebrekestelling is vereist, in verzuim en is hij een vertragingsrente ter hoogte van de wettelijke (handels-) rente verschuldigd over het openstaande bedrag, per maand of gedeelte daarvan.

6. De buitengerechtelijke kosten, verbonden aan de incasso van een niet of niet geheel betaalde factuur, zijn voor rekening van Koper. De kosten zijn vastgesteld op een bedrag van 15% van het niet tijdig betaalde bedrag, met een minimum van 200 euro per factuur.

7. Koper dient tevens alle door Ophea The Label gemaakte proceskosten te vergoeden.

8. Door Koper gedane betalingen strekken steeds ter afdoening van alle verschuldigde rente en kosten en vervolgens van opeisbare facturen die het langst openstaan, zelfs al vermeldt Koper dat de voldoening betrekking heeft op een latere factuur.

9. Indien Koper in staat van faillissement wordt verklaard, Koper surséance van betaling aanvraagt dan wel indien er beslag op alle vermogensbestanddelen van Koper wordt gelegd, Koper overlijdt en indien Koper in liquidatie treedt of wordt ontbonden is de vordering tot betaling direct opeisbaar. In voorgaande gevallen heeft Ophea The Label het recht de overeenkomst te beëindigen of op te schorten zonder ingebrekestelling en zonder dat Koper recht heeft op een schadevergoeding.

Artikel 8 Overmacht

1. Indien een toeleverancier van Ophea The Label, door welke oorzaak dan ook, in gebreke blijft met leveren, danwel niet tijdig of niet deugdelijk levert, geldt dit ten aanzien van Koper voor Ophea The Label als overmacht vanaf de in artikel 4 lid 3 genoemde naleveringstermijn. Vanaf die datum geldt voorts als overmacht: epidemie, ijsgang, extreme weersomstandigheden, terroristische aanslagen, overstroming, juridische restricties, staking, overheidsmaatregelen, vertraging in de aanvoer, uitvoerverbod, oproer, oorlog, mobilisatie, transportbelemmering, defecten aan machines, storing in de levering van energie, invoerbelemmering, brand en alle andere vormen van overmacht.

2. In geval van overmacht heeft Ophea The Label het recht haar verplichtingen uit de Overeenkomst op te schorten. Indien de overmachtssituatie meer dan drie (3) maanden heeft voortgeduurd heeft Ophea The Label het recht de Overeenkomst schriftelijk te ontbinden. Doch slechts voor het gedeelte dat nog niet door Ophea The Label is nagekomen.

3. De verplichtingen van Koper worden, wanneer Ophea The Label zich op de hiervoor beschreven omstandigheden beroept, tevens opgeschort. Indien de overmachtssituatie meer dan drie (3) maanden heeft voortgeduurd heeft Koper tevens het recht de Overeenkomst schriftelijk te ontbinden. Doch slechts voor het gedeelte dat nog niet door Dooruiter is nagekomen.

Artikel 9 Eigendomsvoorbehoud

1. Ophea The Label behoudt zich het eigendomsrecht voor van alle door haar krachtens enige overeenkomst aan Koper geleverde en/of nog te leveren Producten, totdat de koopprijs daarvan geheel is voldaan, zulks met inachtneming van artikel 7 lid 9. Indien Ophea The Label in het kader van de Overeenkomst ten behoeve van Koper door Koper te vergoeden werkzaamheden verricht, geldt de voorbehouden eigendom tevens totdat Koper de daaruit voortvloeiende vorderingen geheel heeft voldaan. De voorbehouden eigendom geldt tevens totdat Koper de vorderingen, die Ophea The Label jegens Koper mocht verkrijgen wegens tekort schieten van Koper in één of meer van zijn verplichtingen jegens Ophea The Label, geheel heeft voldaan.

2. Koper is gehouden de onder eigendomsvoorbehoud geleverde Producten met de nodige zorgvuldigheid en als herkenbaar eigendom van Ophea The Label te bewaren.

3. Koper is tevens gehouden de geleverde Producten voor de duur van de voorbehouden eigendom tegen brand-, ontploffings- en waterschade, alsmede tegen diefstal, te verzekeren en de polissen van deze verzekeringen aan Ophea The Label op eerste verzoek van Ophea The Label ter inzage te geven.

4. Zolang de eigendom van de geleverde Producten niet op Koper is overgegaan, mag deze die Producten, althans tot aan de datum van zijn eventuele faillissement of surséance van betaling, slechts in het kader van zijn normale bedrijfsuitoefening verkopen en mag hij deze niet verpanden of aan een derde enig ander recht daarop verlenen.

5. Ophea The Label heeft te allen tijde toegang tot de onder eigendomsvoorbehoud geleverde Producten. Voor zover Koper het in zijn macht heeft Ophea The Label toegang te verschaffen.

6. Indien Koper in zijn (betalings)verplichtingen tekort schiet, is Dooruiter gerechtigd op kosten van Koper de onder eigendomsvoorbehoud geleverde Producten, ter keuze van Ophea The Label, tijdelijk of definitief terug te nemen. Koper machtigt Ophea The Label hierbij reeds nu vooralsdan om het terrein en/of het perceel, waar de Producten zich bevinden, te bedreden teneinde deze te kunnen terugnemen.

Artikel 10. Bankgarantie en/of “irrevocable and confirmed letter of credit”

1. Indien Koper in de nakoming van zijn (betalings)verplichtingen jegens Ophea The Label tekort schiet of Ophea The Label goede grond geeft te vrezen dat hij in die verplichtingen tekort zal schieten en bij iedere verandering in de zakelijke situatie van Koper, is Koper, zodra Ophea The Label daaroe te kennen geeft, verplicht om Ophea The Label onverwijld een bankgarantie en/of “irrevocable and confirmed letter of credit” af te geven tot (meerdere) zekerheid van nakoming van zijn (betalings)verplichtingen jegens Ophea The Label. Indien Koper hieraan niet voldoet, is dit een toerekenbare tekortkoming jegens Ophea The Label en heeft Ophea The Label het recht de Overeenkomst te ontbinden.

Artikel 11. Wederverkoop

1. Indien Koper de Producten wederverkoopt, is hij verplicht in elke vorm van publicaties en/of reclame-uitingen de adviesprijzen en de daaraan gekoppelde kwaliteitsbenamingen, één en ander zoals vermeld in de meest recente publicatie van Ophea The Label, te handhaven, met dien verstande dat het is toegestaan om de kosten van de door Ophea The Label te verrichten werkzaamheden in het kader van de Overeenkomst niet te berekenen.

2. Eerdere publicaties van Ophea The Label verliezen hun gelding door openbaarmaking van een nieuwe publicatie door Ophea The Label.

3. Koper is verplicht bij levering aan een wederverkoper de in dit artikel bedoelde verplichtingen bindend op te leggen aan deze wederverkoper, alsmede deze te verplichten hetzelfde te doen ten aanzien van eventuele opvolgende wederverkopers.

4. Koper is te allen tijde vrij om andere verkoopprijzen te hanteren voor de aan hem geleverde Producten, mits in publicaties en/of reclame-uitingen wordt afgezien van het gebruik van de aan de betreffende Producten verbonden kwaliteitsbenamingen.

Artikel 12. Garantie

1. Ophea The Label staat er voor in dat de Producten voldoen aan de Overeenkomst, de in haar aanbieding vermelde specificaties, aan de redelijke eisen van deugdelijkheid en/of de op de datum van de totstandkoming van de Overeenkomst bestaande wettelijke bepalingen en/of overheidsvoorschriften.

2. Indien het voorgaande uit lid 1 onverhoopt niet het geval is, zal Ophea The Label, naar haar keuze, hetzij de geleverde Producten – na terugontvangst in de oorspronkelijke staat – geheel of gedeeltelijk vervangen door gelijkwaardige nieuwe Producten, hetzij de geleverde Producten repareren.

3. Onder de garantie vallen niet de kosten van de door Ophea The Label te verrichten werkzaamheden in het kader van de Overeenkomst, hulpmaterialen en eventuele andere bijkomende kosten.

4. De in lid 1 genoemde garantie geldt niet indien:
- Koper jegens Dooruiter in gebreke is;
- Bij de aankoop van de geleverde Producten, door Koper niet of onvoldoende rekening is gehouden met de eigenschappen van de Producten;
- De ondeugdelijkheid geen nadelige consequenties heeft voor het normale gebruik van de geleverde Producten;
- Er sprake is van geringe in de bedrijfstak gebruikelijke en/of technisch onvermijdelijke afwijkingen in kwaliteit, afmetingen, kleuren, materiaalstructuur, finish;
- De geleverde Producten niet zijn toegepast en/of behandeld en/of gebruikt conform de door Dooruiter gegeven aanwijzingen ten aanzien daarvan;
- Ingeval van zichtbare gebreken, de geleverde Producten versneden, verknipt, of op enige andere wijze bewerkt, verwerkt, gebruikt of beschadigd zijn;
- De geleverde Producten aan abnormale omstandigheden, zoals vervuiling, geweld van buitenaf of overbelasting zijn blootgesteld;
- Door Koper zelf of door derden reparaties zijn verricht aan de door Dooruiter geleverde Producten, zonder voorafgaande schriftelijke toestemming van Dooruiter;
- De termijn voor reclameren, zoals vermeld in lid 5 van dit artikel, is overschreden;
- In geval van verborgen gebreken, twee (2) jaar na datum van levering zijn verstreken.

5. Reclames betreffende zichtbare gebreken dienen binnen acht (8) dagen na levering schriftelijk ter kennis van Ophea The Label te worden gebracht, Tenzij Koper aannemelijk maakt dat hij niet in staat is geweest de Producten binnen die termijn te inspecteren. Reclames betreffende verborgen gebreken, die uitsluitend bij gebruik kunnen blijken, dienen binnen acht (8) dagen nadat deze bij Koper zijn gemeld respectievelijk op redelijke wijze aan Koper hadden kunnen blijken, schriftelijk ter kennis van Ophea The Label te worden gebracht.

6. Indien Ophea The Label, als gevolg van reclame betreffende verborgen gebreken, binnen twee (2) jaar na de levering de geleverde Producten geheel of gedeeltelijk vervangt door nieuwe Producten in dezelfde prijsklasse en voor dezelfde toepassing, brengt Ophea The Label Koper een afschrijving voor gebruik in rekening van 20% van de oorspronkelijk aanschafprijs voor ieder verlopen jaar na de levering.

7. Ondeugdelijkheid van de geleverde Producten geeft Koper nooit het recht zijn betaling op te schorten.

8. Koper heeft nooit het recht de Producten retour te zenden, tenzij Ophea The Label hiermee voorafgaand uitdrukkelijk heeft ingestemd.

Artikel 13. Aansprakelijkheid

1. Ophea The Label is in geval van te late, foutieve of ondeugdelijke levering of gebreken van of aan geleverde Producten en/of verpakkingen of andere tekortkomingen in de nakoming, in geen enkel opzicht aansprakelijk voor de hierdoor veroorzaakte schade, behoudens voor zover er sprake is van opzet of bewuste roekeloosheid van Ophea The Label of haar leidinggevende ondergeschikten.

2. Onverminderd het vorige lid van dit artikel is Ophea The Label in geval van te late, foutieve of ondeugdelijke levering of gebreken van of aan geleverde Producten en/of verpakkingen of andere tekortkomingen in de nakoming, in geen enkel opzicht aansprakelijk voor de hierdoor veroorzaakte schade, indien deze is veroorzaakt door werknemers van Ophea The Label, door Ophea The Label ingeschakelde hulppersonen, of door ondernemingen die tot dezelfde groep van onderneming behoren als Ophea The Label.

3. Een vordering van Koper op grond van dit artikel verjaart één jaar na de datum waarop Koper schade ondervindt c.q. het schade-toebrengen een aanvang heeft genomen.

4. Onverminderd hetgeen in de leden 1 tot en met 3 van dit artikel is bepaald, alsmede in geval Ophea The Label het bepaalde in artikel 12 lid 2 niet kan nakomen, is de aansprakelijkheid van Ophea The Label beperkt tot ten hoogste de factuurwaarde van de onder de Overeenkomst geleverde Producten.

5. Koper vrijwaart Ophea The Label tegen alle aanspraken van derden terzake van door Ophea The Label aan Koper geleverde Producten en/of verpakkingen, waardoor die derde schade mocht hebben geleden, ongeacht oorzaak of tijdstip van ontstaan.

Artikel 14 Boetebeding

1. Indien Koper niet, niet behoorlijk of niet tijdig voldoet aan enige verplichting uit de Overeenkomst, is Ophea The Label gehouden, zonder dat enige ingebrekestelling is vereist, een onmiddellijk opeisbare, niet voor matiging vatbare geldsom te voldoen van 15% van de hoofdsom, met een minimum van 200 euro, onverminderd het recht van Ophea The Label om schadevergoeding op grond van de wet te vorderen.

Artikel 15 Verdere gevolgen van tekort schieten van Koper

1. Onverminderd het in de artikelen 5 en 14 bepaalde kan Ophea The Label in geval van verzuim van Koper alle daaraan naar geldend recht verbonden rechtsgevolgen inroepen en zijn alle vorderingen van Ophea The Label op Koper direct en opeens opeisbaar. Koper wordt geacht in verzuim te zijn in geval hij niet, niet behoorlijk of niet tijdig voldoet aan enige verplichting uit de Algemene Voorwaarden, alsmede in geval van faillissement, surséance van betaling, stilleggen of liquidatie van zijn onderneming.

Artikel 16 Slotbepalingen

1. Op alle onder deze Algemene Voorwaarden gesloten overeenkomsten is Nederlands recht van toepassing.

2. Alle geschillen, terzake waarvan forumkeuze is toegelaten, zullen in eerste aanleg uitsluitend worden voorgelegd aan de rechter te Den Bosch.

3. In geval van nietigheid van één of meerdere bepalingen van deze Algemene Voorwaarden blijven de overige bepalingen van de Algemene Voorwaarden van kracht. Parijen zullen in overleg een vervangende bepaling opstellen.

4. Indien in de Algemene Voorwaarden wordt gesproken van ‘schriftelijk’ wordt hiermee tevens bedoeld communicatie per fax en per e-mail.

5. Het is Koper niet toegestaan om zonder voorafgaande schriftelijke toestemming van Ophea The Label rechten of verplichtingen uit enige Overeenkomst met Ophea The Label over te dragen aan derden.$voorwaarden$, null
from public.portal_settings s
where s.slug = 'ophea'
  and not exists (
    select 1 from public.sales_terms t where t.organization_id = s.organization_id
  );

commit;
