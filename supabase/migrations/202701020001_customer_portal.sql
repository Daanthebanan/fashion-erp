-- Klantomgeving (B2B), fase 1: inloggen en bekijken
--
-- Wholesale-klanten krijgen een eigen inlog op stitchfashionerp.com/portal.
-- Elk bedrijf (organisatie) in STiTch heeft zijn eigen klantomgeving.
--
-- Beveiliging:
-- - Klantgebruikers staan NIET in organization_members. Alle bestaande
--   policies (is_organization_member, is_internal_member) weigeren hen dus
--   al. Er verandert niets aan wat medewerkers en agenten zien.
-- - Wat een klant wel mag zien, komt alleen uit de functies hieronder
--   (security definer). Die bepalen de klant zelf uit auth.uid(); een klant
--   kan nooit een ander klantnummer meegeven.
-- - Beschikbaarheid wordt in de database afgekapt (standaard op 10 per
--   maat); het echte aantal verlaat de database niet.

-- 1. Instellingen per bedrijf ---------------------------------------------

create table if not exists public.portal_settings (
  organization_id uuid primary key
    references public.organizations(id) on delete cascade,
  enabled boolean not null default false,
  slug text unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  display_name text not null default '',
  max_visible_per_size integer not null default 10
    check (max_visible_per_size between 1 and 1000),
  shipping_free_from numeric(12,2) not null default 200 check (shipping_free_from >= 0),
  shipping_costs numeric(12,2) not null default 7.95 check (shipping_costs >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.portal_settings enable row level security;

drop policy if exists "internal members read portal settings" on public.portal_settings;
create policy "internal members read portal settings"
on public.portal_settings for select to authenticated
using (public.is_internal_member(organization_id));

drop policy if exists "admins manage portal settings" on public.portal_settings;
create policy "admins manage portal settings"
on public.portal_settings for all to authenticated
using (
  public.has_organization_role(
    organization_id, array['owner','admin']::public.organization_role[]
  )
)
with check (
  public.has_organization_role(
    organization_id, array['owner','admin']::public.organization_role[]
  )
);

-- 2. Klantgebruikers -------------------------------------------------------
--
-- Eén inlog (auth.users) kan bij meerdere bedrijven horen, maar per bedrijf
-- bij precies één klant.

create table if not exists public.customer_portal_users (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null
    references public.organizations(id) on delete cascade,
  customer_id uuid not null
    references public.customers(id) on delete cascade,
  user_id uuid not null
    references auth.users(id) on delete cascade,
  email text not null default '',
  full_name text not null default '',
  language text not null default 'nl' check (language in ('nl', 'en')),
  active boolean not null default true,
  invited_by uuid references auth.users(id) on delete set null,
  invited_at timestamptz not null default now(),
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, user_id)
);

create index if not exists customer_portal_users_customer_idx
  on public.customer_portal_users(organization_id, customer_id);
create index if not exists customer_portal_users_user_idx
  on public.customer_portal_users(user_id);

alter table public.customer_portal_users enable row level security;

drop policy if exists "internal members read portal users" on public.customer_portal_users;
create policy "internal members read portal users"
on public.customer_portal_users for select to authenticated
using (
  public.is_internal_member(organization_id)
  or user_id = (select auth.uid())
);

drop policy if exists "internal members manage portal users" on public.customer_portal_users;
create policy "internal members manage portal users"
on public.customer_portal_users for all to authenticated
using (public.is_internal_member(organization_id))
with check (public.is_internal_member(organization_id));

-- 3. Hulpfuncties ----------------------------------------------------------

-- De klant (customers.id) van de ingelogde klantgebruiker bij dit bedrijf,
-- alleen als de gebruiker actief is en de klantomgeving aan staat.
create or replace function public.portal_customer_id(p_organization_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u.customer_id
  from public.customer_portal_users u
  join public.portal_settings s on s.organization_id = u.organization_id
  join public.customers c on c.id = u.customer_id
  where u.organization_id = p_organization_id
    and u.user_id = (select auth.uid())
    and u.active = true
    and s.enabled = true
    and c.active = true
  limit 1;
$$;

create or replace function public.is_portal_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.customer_portal_users u
    where u.user_id = (select auth.uid()) and u.active = true
  );
$$;

-- Bij welke bedrijven kan deze gebruiker inloggen, en als welke klant.
create or replace function public.portal_memberships()
returns table (
  organization_id uuid,
  organization_name text,
  slug text,
  display_name text,
  customer_id uuid,
  customer_name text,
  language text
)
language sql
stable
security definer
set search_path = ''
as $$
  select u.organization_id,
    o.name::text,
    s.slug,
    coalesce(nullif(s.display_name, ''), o.name::text),
    u.customer_id,
    c.company_name,
    u.language
  from public.customer_portal_users u
  join public.organizations o on o.id = u.organization_id
  join public.portal_settings s on s.organization_id = u.organization_id
  join public.customers c on c.id = u.customer_id
  where u.user_id = (select auth.uid())
    and u.active = true
    and s.enabled = true
    and c.active = true
  order by 4;
$$;

-- Naam en logo voor de inlogpagina van een bedrijf (ook zonder inlog).
create or replace function public.portal_branding(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'slug', s.slug,
    'name', coalesce(nullif(s.display_name, ''), o.name::text),
    'logo', coalesce(cs.settings->>'logoDataUrl', '')
  )
  from public.portal_settings s
  join public.organizations o on o.id = s.organization_id
  left join public.company_settings cs on cs.organization_id = s.organization_id
  where s.slug = lower(p_slug)
    and s.enabled = true;
$$;

-- Eigen taal en laatste inlog bijwerken.
create or replace function public.portal_set_language(p_language text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.customer_portal_users
     set language = case when p_language = 'en' then 'en' else 'nl' end,
         updated_at = now()
   where user_id = (select auth.uid());
$$;

create or replace function public.portal_touch_login(p_organization_id uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.customer_portal_users
     set last_login_at = now()
   where user_id = (select auth.uid())
     and organization_id = p_organization_id;
$$;

-- 4. Gegevens voor de klant ------------------------------------------------

-- Bedrijf, klantgegevens (alleen lezen) en instellingen.
create or replace function public.portal_profile(p_organization_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select public.portal_customer_id(p_organization_id) as customer_id
  )
  select jsonb_build_object(
    'organization', jsonb_build_object(
      'id', o.id,
      'name', coalesce(nullif(s.display_name, ''), o.name::text),
      'slug', s.slug,
      'logo', coalesce(cs.settings->>'logoDataUrl', ''),
      'email', coalesce(cs.settings->>'email', ''),
      'phone', coalesce(cs.settings->>'phone', ''),
      'website', coalesce(cs.settings->>'website', '')
    ),
    'settings', jsonb_build_object(
      'maxVisiblePerSize', s.max_visible_per_size,
      'shippingFreeFrom', s.shipping_free_from,
      'shippingCosts', s.shipping_costs
    ),
    'customer', jsonb_build_object(
      'id', c.id,
      'pricingId', coalesce(c.legacy_id, c.id::text),
      'customerNumber', c.customer_number,
      'companyName', c.company_name,
      'contactPerson', coalesce(c.contact_person, ''),
      'email', coalesce(c.email, ''),
      'phone', coalesce(c.phone, ''),
      'street', coalesce(c.profile->>'street', ''),
      'houseNumber', coalesce(c.profile->>'houseNumber', ''),
      'houseNumberAddition', coalesce(c.profile->>'houseNumberAddition', ''),
      'postalCode', coalesce(c.profile->>'postalCode', ''),
      'city', coalesce(c.city, ''),
      'country', coalesce(c.profile->>'country', c.country_code, ''),
      'deliveryAddress', case when c.profile->>'useDifferentDeliveryAddress' = 'true' then jsonb_build_object(
        'street', coalesce(c.profile->>'deliveryStreet', ''),
        'houseNumber', coalesce(c.profile->>'deliveryHouseNumber', ''),
        'houseNumberAddition', coalesce(c.profile->>'deliveryHouseNumberAddition', ''),
        'postalCode', coalesce(c.profile->>'deliveryPostalCode', ''),
        'city', coalesce(c.profile->>'deliveryCity', ''),
        'country', coalesce(c.profile->>'deliveryCountry', '')
      ) else null end,
      'chamberOfCommerceNumber', coalesce(c.chamber_of_commerce_number, ''),
      'vatNumber', coalesce(c.vat_number, ''),
      'paymentDays', c.payment_days,
      'priceListId', coalesce(nullif(c.profile->>'priceListId', ''), 'price-list-standard'),
      'discountPercentage', case
        when jsonb_typeof(c.profile->'discountPercentage') = 'number' then (c.profile->>'discountPercentage')::numeric
        when c.profile->>'discountPercentage' ~ '^\s*\d+(\.\d+)?\s*$' then (c.profile->>'discountPercentage')::numeric
        else 0 end
    )
  )
  from me
  join public.customers c on c.id = me.customer_id
  join public.organizations o on o.id = p_organization_id
  join public.portal_settings s on s.organization_id = p_organization_id
  left join public.company_settings cs on cs.organization_id = p_organization_id;
$$;

-- Collectie: alle artikelen met open-to-buy, zonder inkoopprijs, kostprijs,
-- marge of leverancier. Per variant het aantal dat vrij is, afgekapt op het
-- maximum dat het bedrijf wil tonen. Varianten die niet gemaakt worden,
-- vallen weg.
create or replace function public.portal_catalog(p_organization_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select public.portal_customer_id(p_organization_id) as customer_id
  ),
  cap as (
    select s.max_visible_per_size as max_visible
    from public.portal_settings s
    where s.organization_id = p_organization_id
  ),
  purchased as (
    select l.variant_id, sum(l.ordered_quantity) as qty
    from public.purchase_order_lines l
    join public.purchase_orders o on o.id = l.purchase_order_id
    where o.organization_id = p_organization_id
      and o.status::text <> 'Geannuleerd'
    group by l.variant_id
  ),
  sold as (
    select l.variant_id, sum(l.quantity) as qty
    from public.sales_order_lines l
    join public.sales_orders o on o.id = l.sales_order_id
    where o.organization_id = p_organization_id
      and o.status::text not in ('Concept', 'Geannuleerd')
    group by l.variant_id
  ),
  variants as (
    select v.*,
      coalesce(pu.qty, 0) as purchased_qty,
      greatest(coalesce(pu.qty, 0) - coalesce(so.qty, 0), 0) as free_qty
    from public.product_variants v
    left join purchased pu on pu.variant_id = v.id
    left join sold so on so.variant_id = v.id
    where v.organization_id = p_organization_id
      and coalesce(v.profile->>'notProduced', 'false') <> 'true'
  ),
  visible as (
    select p.*
    from public.products p
    where p.organization_id = p_organization_id
      and p.active = true
      and coalesce(p.profile->>'status', 'Actief') <> 'Inactief'
      and exists (
        select 1 from variants v where v.product_id = p.id and v.purchased_qty > 0
      )
  ),
  images as (
    select distinct on (l.entity_id)
      l.entity_id as product_id,
      a.storage_bucket,
      a.storage_path
    from public.media_asset_links l
    join public.media_assets a on a.id = l.asset_id
    where l.organization_id = p_organization_id
      and l.entity_type = 'PRODUCT'
      and a.status = 'APPROVED'
      and a.kind = 'IMAGE'
      and a.archived_at is null
    order by l.entity_id,
      (l.role = 'PACKSHOT') desc,
      l.is_primary desc,
      l.sort_order asc
  )
  select case when (select customer_id from me) is null then null else
    coalesce(jsonb_agg(item order by item->>'code'), '[]'::jsonb)
  end
  from (
    select jsonb_build_object(
      'id', p.id,
      'code', p.product_code,
      'name', p.name,
      'nameEn', coalesce(p.profile->>'nameEn', ''),
      'description', coalesce(p.profile->>'description', ''),
      'descriptionEn', coalesce(p.profile->>'descriptionEn', ''),
      'brand', coalesce(p.brand, ''),
      'collection', coalesce(p.profile->>'collection', p.season, ''),
      'category', coalesce(p.profile->>'category', p.category, ''),
      'material', coalesce(p.profile->>'material', p.material, ''),
      'fit', coalesce(p.profile->>'fit', ''),
      'colors', coalesce(p.profile->'colors', '[]'::jsonb),
      'sizes', coalesce(p.profile->'sizes', '[]'::jsonb),
      'basePrice', case
        when jsonb_typeof(p.profile->'wholesalePrice') = 'number' then (p.profile->>'wholesalePrice')::numeric
        else p.sales_price end,
      'recommendedRetailPrice', case
        when jsonb_typeof(p.profile->'recommendedRetailPrice') = 'number' then (p.profile->>'recommendedRetailPrice')::numeric
        else 0 end,
      'image', case when i.storage_path is null then null
        else jsonb_build_object('bucket', i.storage_bucket, 'path', i.storage_path) end,
      'variants', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', v.id,
          'sku', v.sku,
          'color', coalesce(v.color, v.profile->>'color', ''),
          'size', coalesce(v.size, v.profile->>'size', ''),
          'basePrice', case
            when jsonb_typeof(v.profile->'wholesalePrice') = 'number'
              and (v.profile->>'wholesalePrice')::numeric > 0
              then (v.profile->>'wholesalePrice')::numeric
            else null end,
          'available', least(v.free_qty, (select max_visible from cap)),
          'soldOut', v.free_qty <= 0
        ) order by v.color, v.size)
        from variants v
        where v.product_id = p.id
      ), '[]'::jsonb)
    ) as item
    from visible p
    left join images i on i.product_id = p.id
  ) items;
$$;

-- Geschiedenis: verkooporders (geen concepten), met regels en leveringen.
create or replace function public.portal_orders(p_organization_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select public.portal_customer_id(p_organization_id) as customer_id
  )
  select case when (select customer_id from me) is null then null else
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id,
        'orderNumber', o.order_number,
        'orderDate', o.order_date,
        'requestedDeliveryDate', o.requested_delivery_date,
        'status', o.status::text,
        'subtotal', o.subtotal,
        'vat', o.vat,
        'total', o.total,
        'lines', coalesce((
          select jsonb_agg(jsonb_build_object(
            'productCode', p.product_code,
            'productName', p.name,
            'color', coalesce(v.color, ''),
            'size', coalesce(v.size, ''),
            'quantity', l.quantity,
            'deliveredQuantity', l.delivered_quantity,
            'unitPrice', l.unit_price,
            'discountPercentage', l.discount_percentage,
            'lineTotal', l.line_total
          ) order by p.product_code, v.color, v.size)
          from public.sales_order_lines l
          join public.product_variants v on v.id = l.variant_id
          join public.products p on p.id = v.product_id
          where l.sales_order_id = o.id
        ), '[]'::jsonb),
        'deliveries', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', d.id,
            'deliveryNumber', d.delivery_number,
            'deliveryDate', d.delivery_date,
            'quantity', (select coalesce(sum(dl.quantity), 0)
                         from public.sales_delivery_lines dl
                         where dl.sales_delivery_id = d.id)
          ) order by d.delivery_date desc)
          from public.sales_deliveries d
          where d.sales_order_id = o.id
        ), '[]'::jsonb)
      ) order by o.order_date desc, o.order_number desc)
      from public.sales_orders o
      where o.organization_id = p_organization_id
        and o.customer_id = (select customer_id from me)
        and o.status::text <> 'Concept'
    ), '[]'::jsonb)
  end;
$$;

-- Geschiedenis: definitieve facturen en creditfacturen.
create or replace function public.portal_invoices(p_organization_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select public.portal_customer_id(p_organization_id) as customer_id
  )
  select case when (select customer_id from me) is null then null else
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id,
        'invoiceNumber', i.invoice_number,
        'invoiceDate', i.invoice_date,
        'dueDate', i.due_date,
        'status', i.status,
        'subtotal', i.subtotal,
        'vat', i.vat,
        'total', i.total,
        'outstandingAmount', i.outstanding_amount,
        'orderNumber', so.order_number
      ) order by i.invoice_date desc, i.invoice_number desc)
      from public.invoices i
      left join public.sales_orders so on so.id = i.sales_order_id
      where i.organization_id = p_organization_id
        and i.customer_id = (select customer_id from me)
        and i.status not in ('Concept', 'Vervallen')
    ), '[]'::jsonb)
  end;
$$;

-- 5. Beheer door het bedrijf -------------------------------------------------

-- Een bestaand account (na de uitnodigingsmail) koppelen aan een klant.
-- Alleen interne medewerkers van het bedrijf; nooit iemand die al medewerker
-- of agent van dit bedrijf is.
create or replace function public.portal_link_user(
  p_organization_id uuid,
  p_customer_id uuid,
  p_email text,
  p_full_name text,
  p_language text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_id uuid;
begin
  if not public.is_internal_member(p_organization_id) then
    raise exception 'Alleen medewerkers van dit bedrijf kunnen klanten uitnodigen';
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
$$;

-- 6. Rechten op de functies --------------------------------------------------

revoke all on function public.portal_customer_id(uuid) from public;
revoke all on function public.is_portal_user() from public;
revoke all on function public.portal_memberships() from public;
revoke all on function public.portal_branding(text) from public;
revoke all on function public.portal_set_language(text) from public;
revoke all on function public.portal_touch_login(uuid) from public;
revoke all on function public.portal_profile(uuid) from public;
revoke all on function public.portal_catalog(uuid) from public;
revoke all on function public.portal_orders(uuid) from public;
revoke all on function public.portal_invoices(uuid) from public;
revoke all on function public.portal_link_user(uuid, uuid, text, text, text) from public;

grant execute on function public.portal_customer_id(uuid) to authenticated;
grant execute on function public.is_portal_user() to authenticated;
grant execute on function public.portal_memberships() to authenticated;
grant execute on function public.portal_branding(text) to anon, authenticated;
grant execute on function public.portal_set_language(text) to authenticated;
grant execute on function public.portal_touch_login(uuid) to authenticated;
grant execute on function public.portal_profile(uuid) to authenticated;
grant execute on function public.portal_catalog(uuid) to authenticated;
grant execute on function public.portal_orders(uuid) to authenticated;
grant execute on function public.portal_invoices(uuid) to authenticated;
grant execute on function public.portal_link_user(uuid, uuid, text, text, text) to authenticated;
