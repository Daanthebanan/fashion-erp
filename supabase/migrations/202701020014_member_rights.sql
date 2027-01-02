-- Rechten per gebruiker, afgedwongen door de database.
--
-- Tot nu toe mocht elke medewerker vrijwel alles wijzigen, ook met de rol
-- "Alleen lezen". Nu geldt per onderdeel: geen toegang, bekijken of bewerken.
--
--  * De rol geeft de standaardrechten; organization_members.permissions bevat
--    alleen de afwijkingen, bijvoorbeeld {"finance":"view"}.
--  * Eigenaar en administrator mogen altijd alles.
--  * Agenten houden hun eigen, strengere regels (migratie 202612210001).
--  * Klanten in de klantomgeving hebben geen directe toegang; dat blijft zo.
--
-- De regels zijn "restrictive": ze komen bovenop de bestaande policies en
-- kunnen alleen iets afnemen. Dezelfde indeling staat in
-- src/lib/auth/rights.ts; wijzig ze samen. Opnieuw uitvoeren kan geen kwaad.

begin;

-- 1. Afwijkende rechten per gebruiker ---------------------------------------

alter table public.organization_members
  add column if not exists permissions jsonb;

alter table public.organization_members
  drop constraint if exists organization_members_permissions_valid;
alter table public.organization_members
  add constraint organization_members_permissions_valid check (
    permissions is null
    or (
      jsonb_typeof(permissions) = 'object'
      and not jsonb_path_exists(
        permissions,
        '$.* ? (@ != "none" && @ != "view" && @ != "edit")'
      )
    )
  );

-- 2. Het recht van een rol op een onderdeel ---------------------------------

create or replace function public.member_right(
  p_role text,
  p_permissions jsonb,
  p_area text
)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_role in ('owner', 'admin') then 'edit'
    when p_role = 'agent' then 'none'
    when p_permissions ->> p_area in ('none', 'view', 'edit') then p_permissions ->> p_area
    when p_role = 'read_only' then 'view'
    when p_role = 'sales' then case
      when p_area = 'sales' then 'edit'
      when p_area in ('products', 'inventory') then 'view'
      else 'none' end
    when p_role = 'purchasing' then case
      when p_area in ('purchasing', 'products', 'ai_studio') then 'edit'
      when p_area in ('sales', 'inventory') then 'view'
      else 'none' end
    when p_role = 'warehouse' then case
      when p_area = 'inventory' then 'edit'
      when p_area in ('sales', 'purchasing', 'products') then 'view'
      else 'none' end
    when p_role = 'finance' then case
      when p_area = 'finance' then 'edit'
      when p_area in ('sales', 'purchasing', 'reports') then 'view'
      else 'none' end
    else 'none'
  end;
$$;

-- De bedrijven waar de ingelogde gebruiker dit mag, voor minstens één van de
-- onderdelen. Agenten gaan hier altijd door: voor hen gelden de eigen regels.
create or replace function public.organizations_with_right(
  p_level text,
  p_areas text[]
)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.organization_id
  from public.organization_members m
  where m.user_id = (select auth.uid())
    and m.active = true
    and (
      m.role::text = 'agent'
      or exists (
        select 1
        from unnest(p_areas) as area
        where public.member_right(m.role::text, m.permissions, area) = 'edit'
           or (
             p_level = 'view'
             and public.member_right(m.role::text, m.permissions, area) = 'view'
           )
      )
    );
$$;

revoke all on function public.organizations_with_right(text, text[]) from public;
grant execute on function public.organizations_with_right(text, text[]) to authenticated;

-- 3. Regels per tabel -------------------------------------------------------
--
-- "wijzigen" bevat elk onderdeel dat de tabel bij normaal werk bijwerkt: een
-- levering wijzigt bijvoorbeeld ook de voorraad. "lezen" is leeg als elke
-- medewerker de gegevens nodig heeft, omdat schermen er anders verkeerd mee
-- rekenen (zoals de voorraad bij een verkooporder).

do $$
declare
  r record;
  v_write text;
  v_read text;
begin
  for r in
    select * from (values
      ('customers',             '{sales,finance}', '{sales,finance,inventory,purchasing,reports}'),
      ('customer_portal_users', '{sales}', null),
      ('customer_portal_links', '{sales}', null),
      ('sales_orders',          '{sales,inventory}', '{sales,inventory,purchasing,finance,reports}'),
      ('sales_order_lines',     '{sales,inventory,purchasing,products}', '{sales,inventory,purchasing,products,finance,reports}'),
      ('sales_deliveries',      '{sales,inventory}', '{sales,inventory,finance,reports}'),
      ('sales_delivery_lines',  '{sales,inventory}', '{sales,inventory,finance,reports}'),
      ('invoices',              '{finance}', '{finance,reports}'),
      ('invoice_lines',         '{finance}', '{finance,reports}'),
      ('invoice_payments',      '{finance}', '{finance,reports}'),
      ('suppliers',             '{purchasing}', '{purchasing,products,inventory,finance,reports}'),
      ('purchase_orders',       '{purchasing,inventory}', '{purchasing,inventory,sales,finance,reports}'),
      ('purchase_order_lines',  '{purchasing,inventory}', '{purchasing,inventory,sales,finance,reports}'),
      ('purchase_receipts',     '{purchasing,inventory}', '{purchasing,inventory,products,finance,reports}'),
      ('purchase_receipt_lines','{purchasing,inventory}', '{purchasing,inventory,products,finance,reports}'),
      ('purchase_planning_product_decisions', '{purchasing}', null),
      ('products',              '{products}', null),
      ('product_variants',      '{products,inventory,sales,purchasing}', null),
      ('price_lists',           '{products}', null),
      ('price_agreements',      '{products,sales}', null),
      ('pricing_promotions',    '{products}', null),
      ('scheduled_article_prices', '{products}', null),
      ('media_assets',          '{products,ai_studio}', null),
      ('media_asset_links',     '{products,ai_studio}', null),
      ('stock_balances',        '{inventory,sales,purchasing,products}', null),
      ('inventory_movements',   '{inventory,sales,purchasing,products}', null),
      ('stock_locations',       '{inventory}', null),
      ('ai_studio_jobs',        '{ai_studio,products}', '{ai_studio,products}'),
      ('ai_studio_models',      '{ai_studio}', '{ai_studio}'),
      ('ai_studio_reviews',     '{ai_studio}', '{ai_studio}'),
      ('company_settings',      '{settings}', null)
    ) as regels(tabel, wijzigen, lezen)
  loop
    v_write := format(
      'organization_id in (select public.organizations_with_right(''edit'', %L::text[]))',
      r.wijzigen
    );
    execute format('drop policy if exists "rights insert" on public.%I', r.tabel);
    execute format('drop policy if exists "rights update" on public.%I', r.tabel);
    execute format('drop policy if exists "rights delete" on public.%I', r.tabel);
    execute format('drop policy if exists "rights select" on public.%I', r.tabel);

    execute format('create policy "rights insert" on public.%I as restrictive for insert to authenticated with check (%s)', r.tabel, v_write);
    execute format('create policy "rights update" on public.%I as restrictive for update to authenticated using (%s) with check (%s)', r.tabel, v_write, v_write);
    execute format('create policy "rights delete" on public.%I as restrictive for delete to authenticated using (%s)', r.tabel, v_write);

    if r.lezen is not null then
      v_read := format(
        'organization_id in (select public.organizations_with_right(''view'', %L::text[]))',
        r.lezen
      );
      execute format('create policy "rights select" on public.%I as restrictive for select to authenticated using (%s)', r.tabel, v_read);
    end if;
  end loop;
end;
$$;

-- 4. Gedeelde bedrijfsdata (sleutel/waarde) ---------------------------------
--
-- Wie een sleutel mag opslaan, kan hem ook altijd lezen. Anders zou iemand
-- een lijst die hij niet ziet, kunnen overschrijven met een lege lijst.

create or replace function public.shared_state_write_areas(p_key text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case
    when p_key like 'stitch-erp-exact-%'
      or p_key in ('stitch-erp-reminder-log-v1', 'fashion-erp-invoices')
      then array['finance']
    -- Kopie van de leveranciers, met onder andere bankgegevens.
    when p_key = 'stitch-suppliers-v1' then array['purchasing']
    when p_key in (
      'stitch-number-series-v1',
      'stitch-communication-settings-v1',
      'stitch-erp-branding-v1',
      'stitch-erp-module-settings-v1',
      'stitch-erp-users-v1'
    ) then array['settings']
    when p_key in ('stitch-master-data-v1', 'fashion-erp-ean-pool-v1')
      then array['products', 'purchasing', 'settings']
    when p_key in (
      'fashion-erp-pricing-scenarios-v1',
      'fashion-erp-channel-prices-v1',
      'fashion-erp-pricing-history-v1'
    ) then array['products', 'settings']
    when p_key in ('fashion-erp-product-media-v1', 'stitch-ai-color-codes-v1')
      then array['products', 'ai_studio']
    else array['sales','purchasing','products','inventory','finance','ai_studio','settings']
  end;
$$;

drop policy if exists "rights select" on public.shared_application_state;
drop policy if exists "rights insert" on public.shared_application_state;
drop policy if exists "rights update" on public.shared_application_state;
drop policy if exists "rights delete" on public.shared_application_state;

create policy "rights select" on public.shared_application_state
as restrictive for select to authenticated
using (
  (
    public.shared_state_write_areas(storage_key) <> array['finance']
    or organization_id in (
      select public.organizations_with_right('view', array['finance'])
    )
  )
  and (
    storage_key <> 'stitch-suppliers-v1'
    or organization_id in (
      select public.organizations_with_right('view', array['purchasing','products','inventory','finance','reports'])
    )
  )
);

-- Per groep sleutels één vaste vraag, zodat de database die maar één keer
-- hoeft te beantwoorden.
do $$
declare
  v_rule text := '';
  v_areas text[];
begin
  for v_areas in
    select distinct public.shared_state_write_areas(k)
    from unnest(array[
      'stitch-erp-reminder-log-v1', 'stitch-suppliers-v1', 'stitch-number-series-v1', 'stitch-master-data-v1',
      'fashion-erp-pricing-history-v1', 'fashion-erp-product-media-v1', 'overig'
    ]) as k
  loop
    v_rule := v_rule || case when v_rule = '' then '' else ' or ' end || format(
      '(public.shared_state_write_areas(storage_key) = %L::text[] and organization_id in (select public.organizations_with_right(''edit'', %L::text[])))',
      v_areas, v_areas
    );
  end loop;
  execute format('create policy "rights insert" on public.shared_application_state as restrictive for insert to authenticated with check (%s)', v_rule);
  execute format('create policy "rights update" on public.shared_application_state as restrictive for update to authenticated using (%s) with check (%s)', v_rule, v_rule);
  execute format('create policy "rights delete" on public.shared_application_state as restrictive for delete to authenticated using (%s)', v_rule);
end;
$$;

-- 5. Regels opnieuw opslaan -------------------------------------------------
--
-- Bij het wijzigen van een inkooporder of artikel vervangt STiTch de regels.
-- Verwijderen mocht alleen een eigenaar of administrator; voor anderen zouden
-- de oude regels blijven staan. Hele orders, facturen en artikelen verwijderen
-- blijft voor eigenaar en administrator.

drop policy if exists "editors replace purchase order lines" on public.purchase_order_lines;
create policy "editors replace purchase order lines"
on public.purchase_order_lines for delete to authenticated
using (
  public.is_internal_member(organization_id)
  and organization_id in (select public.organizations_with_right('edit', array['purchasing']))
);

drop policy if exists "editors replace product variants" on public.product_variants;
create policy "editors replace product variants"
on public.product_variants for delete to authenticated
using (
  public.is_internal_member(organization_id)
  and organization_id in (select public.organizations_with_right('edit', array['products']))
);

-- 6. Gebruikersbeheer beschermen --------------------------------------------
--
-- Een administrator kon zichzelf of een ander eigenaar maken, of de eigenaar
-- uitschakelen. Voortaan kan alleen een eigenaar dat, en er blijft altijd
-- minstens één eigenaar over. Bij een andere rol vervallen de afwijkingen.

create or replace function public.guard_organization_members()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := coalesce(new.organization_id, old.organization_id);
  v_was_owner boolean := tg_op <> 'INSERT' and old.role::text = 'owner';
  v_is_owner boolean := tg_op <> 'DELETE' and new.role::text = 'owner';
begin
  -- Het hele bedrijf wordt verwijderd: dan gaan de koppelingen gewoon mee.
  if tg_op = 'DELETE'
    and not exists (select 1 from public.organizations o where o.id = v_org) then
    return old;
  end if;

  if (select auth.uid()) is not null
    and (v_was_owner or v_is_owner)
    and not public.has_organization_role(v_org, array['owner']::public.organization_role[]) then
    raise exception 'Alleen een eigenaar kan een eigenaar toevoegen of wijzigen.';
  end if;

  if v_was_owner and old.active
    and not (v_is_owner and new.active and new.organization_id = old.organization_id)
    and not exists (
      select 1 from public.organization_members m
      where m.organization_id = old.organization_id
        and m.user_id <> old.user_id
        and m.role::text = 'owner'
        and m.active
    ) then
    raise exception 'Er moet minstens één eigenaar overblijven.';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  if new.role::text in ('owner', 'admin', 'agent')
    or (tg_op = 'UPDATE' and new.role <> old.role
        and new.permissions is not distinct from old.permissions) then
    new.permissions := null;
  end if;
  return new;
end;
$$;

revoke all on function public.guard_organization_members() from public;

drop trigger if exists guard_organization_members on public.organization_members;
create trigger guard_organization_members
before insert or update or delete on public.organization_members
for each row execute function public.guard_organization_members();

-- 7. Functies die buiten de regels om schrijven -----------------------------
--
-- Deze functies werken met extra bevoegdheden en slaan de policies over. Ze
-- controleren daarom zelf de rechten.

create or replace function public.claim_number_series(
  p_organization_id uuid,
  p_storage_key text,
  p_series_key text,
  p_user_id uuid,
  p_default_series jsonb
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_series jsonb;
  v_index integer;
  v_item jsonb;
  v_next_number integer;
  v_digits integer;
  v_prefix text;
  v_separator text;
  v_claimed text;
begin
  -- Alleen een medewerker van dit bedrijf die ergens iets mag bewerken, en
  -- alleen voor de nummerreeksen. Zonder deze controle kon iedereen nummers
  -- verbruiken, ook zonder inlog.
  if p_storage_key <> 'stitch-number-series-v1'
    or not public.is_internal_member(p_organization_id)
    or p_organization_id not in (
      select public.organizations_with_right('edit', array[
        'sales','purchasing','products','inventory','finance','ai_studio','settings'
      ])
    ) then
    raise exception 'Je hebt geen rechten om een nummer aan te vragen';
  end if;

  insert into public.shared_application_state (
    organization_id,
    storage_key,
    storage_value,
    updated_by,
    updated_at
  )
  values (
    p_organization_id,
    p_storage_key,
    p_default_series::text,
    (select auth.uid()),
    now()
  )
  on conflict (organization_id, storage_key) do nothing;

  select storage_value::jsonb
    into v_series
  from public.shared_application_state
  where organization_id = p_organization_id
    and storage_key = p_storage_key
  for update;

  if v_series is null or jsonb_typeof(v_series) <> 'array' then
    v_series := p_default_series;
  end if;

  select ordinality::integer, value
    into v_index, v_item
  from jsonb_array_elements(v_series) with ordinality
  where value ->> 'key' = p_series_key
  limit 1;

  if v_item is null or coalesce((v_item ->> 'active')::boolean, true) = false then
    return null;
  end if;

  v_next_number := greatest(coalesce((v_item ->> 'nextNumber')::integer, 1), 1);
  v_digits := least(greatest(coalesce((v_item ->> 'digits')::integer, 5), 1), 10);
  v_prefix := coalesce(v_item ->> 'prefix', '');
  v_separator := case when v_prefix = '' then '' else coalesce(v_item ->> 'separator', '') end;
  v_claimed := v_prefix || v_separator || lpad(v_next_number::text, v_digits, '0');

  v_series := jsonb_set(
    v_series,
    array[(v_index - 1)::text, 'nextNumber'],
    to_jsonb(v_next_number + 1),
    false
  );

  update public.shared_application_state
  set storage_value = v_series::text,
      updated_by = (select auth.uid()),
      updated_at = now()
  where organization_id = p_organization_id
    and storage_key = p_storage_key;

  return v_claimed;
end;
$$;

revoke all on function public.claim_number_series(uuid, text, text, uuid, jsonb) from public, anon;
grant execute on function public.claim_number_series(uuid, text, text, uuid, jsonb) to authenticated;

CREATE OR REPLACE FUNCTION public.portal_link_user(p_organization_id uuid, p_customer_id uuid, p_email text, p_full_name text, p_language text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid;
  v_id uuid;
begin
  if not public.is_internal_member(p_organization_id) then
    raise exception 'Alleen medewerkers van dit bedrijf kunnen klanten uitnodigen';
  end if;

  if p_organization_id not in (
    select public.organizations_with_right('edit', array['sales'])
  ) then
    raise exception 'Je hebt geen rechten om klanten uit te nodigen';
  end if;

  if not exists (
    select 1 from public.customers
    where id = p_customer_id and organization_id = p_organization_id
  ) then
    raise exception 'Klant niet gevonden';
  end if;

  select id into v_user
  from auth.users
  where lower(email) = lower(trim(p_email))
  limit 1;

  if v_user is null then
    raise exception 'Er bestaat nog geen account met dit e-mailadres';
  end if;

  if exists (
    select 1 from public.organization_members
    where organization_id = p_organization_id and user_id = v_user
  ) then
    raise exception 'Dit e-mailadres hoort bij een medewerker of agent van dit bedrijf';
  end if;

  insert into public.customer_portal_users (
    organization_id, customer_id, user_id, email, full_name, language,
    active, invited_by, invited_at
  )
  values (
    p_organization_id, p_customer_id, v_user, lower(trim(p_email)),
    coalesce(trim(p_full_name), ''),
    case when p_language = 'en' then 'en' else 'nl' end,
    true, (select auth.uid()), now()
  )
  on conflict (organization_id, user_id) do update
    set customer_id = excluded.customer_id,
        full_name = case when excluded.full_name <> '' then excluded.full_name
                         else public.customer_portal_users.full_name end,
        language = excluded.language,
        active = true,
        invited_by = excluded.invited_by,
        invited_at = now(),
        updated_at = now()
  returning id into v_id;

  return v_id;
end;
$function$;

revoke all on function public.organizations_with_right(text, text[]) from anon;

commit;

-- Controle: dit hoort geen enkele rij te tonen (tabellen met een bedrijf
-- waarvoor nog geen rechtenregel bestaat, op de bewuste uitzonderingen na).
select c.relname as tabel_zonder_rechtenregel
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
join pg_attribute a
  on a.attrelid = c.oid and a.attname = 'organization_id' and not a.attisdropped
where n.nspname = 'public'
  and c.relkind = 'r'
  and not exists (
    select 1 from pg_policies p
    where p.schemaname = 'public' and p.tablename = c.relname and p.policyname = 'rights insert'
  )
  -- Alleen eigenaar/administrator, een eigen rollenlijst, of een logboek.
  and c.relname not in (
    'organization_members', 'portal_settings', 'sales_agencies', 'sales_terms',
    'shopify_product_links', 'shopify_sync_runs', 'shopify_variant_links',
    'organization_cloud_storage', 'audit_log', 'user_preferences'
  );
