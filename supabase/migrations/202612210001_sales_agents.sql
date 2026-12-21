-- Agenten en vertegenwoordigers
--
-- Een agent hoort bij een agentschap (sales_agencies). Een agent ziet alleen
-- klanten en verkooporders van het eigen agentschap, kan alleen
-- conceptorders maken en klaarzetten voor bevestiging, en ziet van
-- artikelen alleen verkoop-/adviesprijs, voorraad en open-to-buy.
--
-- De afscherming is een extra laag van RESTRICTIVE policies: die gelden
-- naast alle bestaande policies, zodat agenten overal worden geweigerd
-- behalve waar hieronder expliciet iets is toegestaan. Voor alle andere
-- rollen verandert er niets.
--
-- De rol wordt als tekst vergeleken (role::text = 'agent'), zodat dit
-- script in één transactie kan draaien na het toevoegen van de enumwaarde.

alter type public.organization_role add value if not exists 'agent';

-- 1. Agentschappen ---------------------------------------------------------

create table if not exists public.sales_agencies (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null
    references public.organizations(id) on delete cascade,
  name text not null,
  contact_person text,
  email text,
  phone text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists sales_agencies_organization_idx
  on public.sales_agencies(organization_id);

alter table public.sales_agencies enable row level security;

alter table public.organization_members
  add column if not exists agency_id uuid
    references public.sales_agencies(id) on delete set null,
  add column if not exists full_name text;

alter table public.customers
  add column if not exists agency_id uuid
    references public.sales_agencies(id) on delete set null;

alter table public.sales_orders
  add column if not exists agency_id uuid
    references public.sales_agencies(id) on delete set null,
  add column if not exists submitted_at timestamptz;

create index if not exists customers_agency_idx on public.customers(agency_id);
create index if not exists sales_orders_agency_idx on public.sales_orders(agency_id);

-- 2. Hulpfuncties ----------------------------------------------------------

create or replace function public.is_agent(target_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members membership
    where membership.organization_id = target_organization_id
      and membership.user_id = (select auth.uid())
      and membership.active = true
      and membership.role::text = 'agent'
  );
$$;

create or replace function public.agent_agency_id(target_organization_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select membership.agency_id
  from public.organization_members membership
  where membership.organization_id = target_organization_id
    and membership.user_id = (select auth.uid())
    and membership.active = true
    and membership.role::text = 'agent'
  limit 1;
$$;

create or replace function public.is_internal_member(target_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members membership
    where membership.organization_id = target_organization_id
      and membership.user_id = (select auth.uid())
      and membership.active = true
      and membership.role::text <> 'agent'
  );
$$;

-- 3. Policies voor agentschappen ------------------------------------------

drop policy if exists "members view agencies" on public.sales_agencies;
create policy "members view agencies"
on public.sales_agencies for select to authenticated
using (
  public.is_internal_member(organization_id)
  or id = public.agent_agency_id(organization_id)
);

drop policy if exists "admins manage agencies" on public.sales_agencies;
create policy "admins manage agencies"
on public.sales_agencies for all to authenticated
using (
  public.has_organization_role(
    organization_id,
    array['owner','admin']::public.organization_role[]
  )
)
with check (
  public.has_organization_role(
    organization_id,
    array['owner','admin']::public.organization_role[]
  )
);

-- 4. Restrictieve laag: agenten overal weigeren ----------------------------
--
-- Elke tabel met een organization_id krijgt per opdracht een restrictieve
-- policy. Voor de tabellen die een agent wel nodig heeft staat hieronder de
-- uitzondering; alle andere tabellen zijn voor agenten volledig dicht.

do $$
declare
  t record;
  sel text;
  ins text;
  upd_using text;
  upd_check text;
  del text;
begin
  for t in
    select c.relname as table_name
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a
      on a.attrelid = c.oid
     and a.attname = 'organization_id'
     and not a.attisdropped
    where n.nspname = 'public'
      and c.relkind = 'r'
      and c.relrowsecurity = true
  loop
    -- standaard: agent nergens
    sel := 'not public.is_agent(organization_id)';
    ins := sel;
    upd_using := sel;
    upd_check := sel;
    del := sel;

    if t.table_name = 'customers' then
      sel := 'not public.is_agent(organization_id) or agency_id = public.agent_agency_id(organization_id)';
      ins := sel;
      upd_using := sel;
      upd_check := sel;

    elsif t.table_name = 'sales_orders' then
      sel := 'not public.is_agent(organization_id) or agency_id = public.agent_agency_id(organization_id)';
      ins := 'not public.is_agent(organization_id) or (agency_id = public.agent_agency_id(organization_id) and status::text = ''Concept'' and submitted_at is null)';
      upd_using := ins;
      -- een agent mag een eigen concept klaarzetten (submitted_at vullen)
      upd_check := 'not public.is_agent(organization_id) or (agency_id = public.agent_agency_id(organization_id) and status::text = ''Concept'')';
      -- verwijderen blijft voor iedereen alleen via de bestaande admin-policy

    elsif t.table_name = 'sales_order_lines' then
      sel := 'not public.is_agent(organization_id) or exists (select 1 from public.sales_orders o where o.id = sales_order_id and o.agency_id = public.agent_agency_id(sales_order_lines.organization_id))';
      ins := 'not public.is_agent(organization_id) or exists (select 1 from public.sales_orders o where o.id = sales_order_id and o.agency_id = public.agent_agency_id(sales_order_lines.organization_id) and o.status::text = ''Concept'' and o.submitted_at is null)';
      upd_using := ins;
      upd_check := ins;
      del := ins;

    elsif t.table_name in ('product_variants', 'stock_balances', 'stock_locations') then
      -- alleen lezen: artikelnummers, kleuren, maten en aantallen
      sel := 'true';

    elsif t.table_name = 'organization_members' then
      -- een agent ziet alleen de eigen koppeling
      sel := 'not public.is_agent(organization_id) or user_id = (select auth.uid())';

    elsif t.table_name = 'sales_agencies' then
      sel := 'true'; -- de gewone policy hierboven beperkt al tot het eigen agentschap
    end if;

    execute format('drop policy if exists "agents restricted select" on public.%I', t.table_name);
    execute format('drop policy if exists "agents restricted insert" on public.%I', t.table_name);
    execute format('drop policy if exists "agents restricted update" on public.%I', t.table_name);
    execute format('drop policy if exists "agents restricted delete" on public.%I', t.table_name);

    execute format('create policy "agents restricted select" on public.%I as restrictive for select to authenticated using (%s)', t.table_name, sel);
    execute format('create policy "agents restricted insert" on public.%I as restrictive for insert to authenticated with check (%s)', t.table_name, ins);
    execute format('create policy "agents restricted update" on public.%I as restrictive for update to authenticated using (%s) with check (%s)', t.table_name, upd_using, upd_check);
    execute format('create policy "agents restricted delete" on public.%I as restrictive for delete to authenticated using (%s)', t.table_name, del);
  end loop;
end $$;

-- 5. Veilige gegevens voor agenten ----------------------------------------

-- Artikelen zonder inkoop-, kostprijzen, marges of leverancier, met per
-- variant de voorraad en open-to-buy (ingekocht min verkocht).
create or replace function public.agent_catalog(p_organization_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with allowed as (
    select public.is_organization_member(p_organization_id) as ok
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
  stock as (
    select b.variant_id,
      sum(b.quantity) as quantity,
      sum(b.reserved_quantity) as reserved
    from public.stock_balances b
    where b.organization_id = p_organization_id
    group by b.variant_id
  )
  select coalesce(jsonb_agg(item order by item->>'code'), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id', p.id,
      'legacyId', p.legacy_id,
      'code', p.product_code,
      'name', p.name,
      'brand', p.brand,
      'collection', coalesce(p.profile->>'collection', p.season),
      'category', coalesce(p.profile->>'category', p.category),
      'garmentType', p.profile->>'garmentType',
      'colorFamily', p.profile->>'colorFamily',
      'material', coalesce(p.profile->>'material', p.material),
      'fit', p.profile->>'fit',
      'seasonType', p.profile->>'seasonType',
      'description', p.profile->>'description',
      'status', coalesce(p.profile->>'status', case when p.active then 'Actief' else 'Inactief' end),
      'vatCode', p.vat_code,
      'wholesalePrice', coalesce((p.profile->>'wholesalePrice')::numeric, p.sales_price, 0),
      'recommendedRetailPrice', coalesce((p.profile->>'recommendedRetailPrice')::numeric, 0),
      'colors', coalesce(p.profile->'colors', '[]'::jsonb),
      'sizes', coalesce(p.profile->'sizes', '[]'::jsonb),
      'createdAt', p.created_at,
      'updatedAt', p.updated_at,
      'variants', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', v.id,
          'legacyId', v.legacy_id,
          'sku', v.sku,
          'color', v.color,
          'colorCode', v.color_code,
          'size', v.size,
          'ean', v.barcode,
          'physicalStock', coalesce(s.quantity, 0),
          'reservedStock', coalesce(s.reserved, 0),
          'availableStock', greatest(coalesce(s.quantity, 0) - coalesce(s.reserved, 0), 0),
          'purchasedQuantity', coalesce(pu.qty, 0),
          'soldQuantity', coalesce(so.qty, 0),
          'openToBuy', coalesce(pu.qty, 0) - coalesce(so.qty, 0)
        ) order by v.color, v.size)
        from public.product_variants v
        left join stock s on s.variant_id = v.id
        left join purchased pu on pu.variant_id = v.id
        left join sold so on so.variant_id = v.id
        where v.product_id = p.id
      ), '[]'::jsonb)
    ) as item
    from public.products p, allowed
    where allowed.ok
      and p.organization_id = p_organization_id
  ) items;
$$;

-- Stamgegevens (kleuren, maten, collecties, merken, producttypes) zonder
-- leveranciers.
create or replace function public.agent_master_data(p_organization_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when public.is_organization_member(p_organization_id) then
      coalesce(
        (
          select (s.storage_value::jsonb) - 'suppliers'
          from public.shared_application_state s
          where s.organization_id = p_organization_id
            and s.storage_key = 'stitch-master-data-v1'
        ),
        '{}'::jsonb
      )
    else null
  end;
$$;

-- Volgend verkoopordernummer over alle orders, ook voor een agent die maar
-- een deel van de orders mag zien.
create or replace function public.next_sales_order_number(p_organization_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_year text := to_char(now(), 'YYYY');
  v_max integer;
begin
  if not public.is_organization_member(p_organization_id) then
    raise exception 'Geen toegang tot deze organisatie';
  end if;

  select coalesce(max(nullif(split_part(order_number, '-', 2), '')::integer), 0)
    into v_max
  from public.sales_orders
  where organization_id = p_organization_id
    and order_number like 'V' || v_year || '-%';

  return 'V' || v_year || '-' || lpad((v_max + 1)::text, 5, '0');
end;
$$;

-- Volgend klantnummer (KLT-0001) over alle klanten.
create or replace function public.next_customer_number(p_organization_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_max integer;
begin
  if not public.is_organization_member(p_organization_id) then
    raise exception 'Geen toegang tot deze organisatie';
  end if;

  select coalesce(max(nullif(regexp_replace(customer_number, '\D', '', 'g'), '')::integer), 0)
    into v_max
  from public.customers
  where organization_id = p_organization_id
    and customer_number ~ '^KLT-\d+$';

  return 'KLT-' || lpad((v_max + 1)::text, 4, '0');
end;
$$;

-- Namen bij gebruikers, voor "Aangemaakt door" op orders.
create or replace function public.member_directory(p_organization_id uuid)
returns table (
  user_id uuid,
  email text,
  full_name text,
  role text,
  active boolean,
  agency_id uuid,
  agency_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id, u.email::text, m.full_name, m.role::text, m.active,
    m.agency_id, a.name
  from public.organization_members m
  join auth.users u on u.id = m.user_id
  left join public.sales_agencies a on a.id = m.agency_id
  where m.organization_id = p_organization_id
    and (
      public.is_internal_member(p_organization_id)
      or (
        public.is_agent(p_organization_id)
        and m.agency_id = public.agent_agency_id(p_organization_id)
      )
    );
$$;

-- Een bestaand account (bijv. na een uitnodiging) koppelen aan de
-- organisatie. Alleen eigenaar en admin.
create or replace function public.upsert_member_by_email(
  p_organization_id uuid,
  p_email text,
  p_role text,
  p_full_name text,
  p_agency_id uuid
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if not public.has_organization_role(
    p_organization_id,
    array['owner','admin']::public.organization_role[]
  ) then
    raise exception 'Alleen een eigenaar of admin kan gebruikers beheren';
  end if;

  if p_role = 'agent' and p_agency_id is null then
    raise exception 'Kies een agentschap voor een agent';
  end if;

  select id into v_user_id
  from auth.users
  where lower(email) = lower(trim(p_email))
  limit 1;

  if v_user_id is null then
    raise exception 'Er bestaat nog geen account met dit e-mailadres';
  end if;

  insert into public.organization_members (
    organization_id, user_id, role, full_name, agency_id, active
  )
  values (
    p_organization_id, v_user_id, p_role::public.organization_role,
    nullif(trim(p_full_name), ''),
    case when p_role = 'agent' then p_agency_id else null end,
    true
  )
  on conflict (organization_id, user_id) do update
    set role = excluded.role,
        full_name = excluded.full_name,
        agency_id = excluded.agency_id,
        active = true;

  return v_user_id;
end;
$$;

grant execute on function public.is_agent(uuid) to authenticated;
grant execute on function public.agent_agency_id(uuid) to authenticated;
grant execute on function public.is_internal_member(uuid) to authenticated;
grant execute on function public.agent_catalog(uuid) to authenticated;
grant execute on function public.agent_master_data(uuid) to authenticated;
grant execute on function public.next_sales_order_number(uuid) to authenticated;
grant execute on function public.next_customer_number(uuid) to authenticated;
grant execute on function public.member_directory(uuid) to authenticated;
grant execute on function public.upsert_member_by_email(uuid, text, text, text, uuid) to authenticated;

-- Controle na afloop: tabellen met RLS maar zonder organization_id krijgen
-- geen agentregel. Deze query toont ze, zodat je kunt nagaan of daar iets
-- gevoeligs in staat.
select c.relname as tabel_zonder_organization_id
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
  and c.relrowsecurity = true
  and not exists (
    select 1 from pg_attribute a
    where a.attrelid = c.oid and a.attname = 'organization_id' and not a.attisdropped
  );
