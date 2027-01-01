-- Prijzen in eigen tabellen
--
-- Prijslijsten, prijsafspraken, toekomstprijzen en promoties stonden als
-- JSON-blokken in shared_application_state. Voor de klantomgeving (B2B) moet
-- de database per klant kunnen afschermen en op de server prijzen kunnen
-- berekenen; daarvoor staan ze nu in echte tabellen.
--
-- De bestaande id's (zoals "price-list-standard" of
-- "price-agreement-1735...") blijven behouden, zodat verwijzingen vanuit
-- klanten (priceListId) en artikelen ongewijzigd werken.
--
-- De oude JSON-blokken worden NIET verwijderd: ze blijven staan als back-up.
-- Stitch leest en schrijft na deze migratie alleen nog de tabellen.
--
-- Toegang: alleen interne medewerkers (geen agenten). Agenten en straks
-- klanten krijgen prijzen alleen via beveiligde databasefuncties.

-- 1. Tabellen ---------------------------------------------------------------

create table if not exists public.price_lists (
  organization_id uuid not null
    references public.organizations(id) on delete cascade,
  id text not null,
  code text not null default '',
  name text not null default '',
  adjustment_percentage numeric(7,3) not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id, id)
);

create table if not exists public.price_agreements (
  organization_id uuid not null
    references public.organizations(id) on delete cascade,
  id text not null,
  price_list_id text not null default '',
  customer_id text not null default '',
  product_id text not null default '',
  variant_id text not null default '',
  min_quantity integer not null default 1 check (min_quantity >= 1),
  unit_price numeric(12,2) not null default 0 check (unit_price >= 0),
  valid_from date,
  valid_until date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id, id)
);

create index if not exists price_agreements_product_idx
  on public.price_agreements(organization_id, product_id);
create index if not exists price_agreements_customer_idx
  on public.price_agreements(organization_id, customer_id);

create table if not exists public.scheduled_article_prices (
  organization_id uuid not null
    references public.organizations(id) on delete cascade,
  id text not null,
  product_id text not null default '',
  variant_id text not null default '',
  sales_price numeric(12,2) not null default 0 check (sales_price >= 0),
  recommended_retail_price numeric(12,2) not null default 0
    check (recommended_retail_price >= 0),
  valid_from date,
  valid_until date,
  note text not null default '',
  is_active boolean not null default true,
  created_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id, id)
);

create index if not exists scheduled_article_prices_product_idx
  on public.scheduled_article_prices(organization_id, product_id);

create table if not exists public.pricing_promotions (
  organization_id uuid not null
    references public.organizations(id) on delete cascade,
  id text not null,
  name text not null default '',
  product_id text not null default '',
  variant_id text not null default '',
  customer_id text not null default '',
  price_list_id text not null default '',
  discount_percentage numeric(7,3) not null default 0,
  fixed_price numeric(12,2) not null default 0 check (fixed_price >= 0),
  valid_from date,
  valid_until date,
  priority integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id, id)
);

-- 2. Afscherming -------------------------------------------------------------
--
-- is_internal_member = actief lid en geen agent. Let op voor fase 1 van de
-- klantomgeving: een nieuwe klantrol moet daar ook worden uitgesloten.

do $$
declare
  t text;
begin
  foreach t in array array[
    'price_lists',
    'price_agreements',
    'scheduled_article_prices',
    'pricing_promotions'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);

    execute format('drop policy if exists "internal members read" on public.%I', t);
    execute format('drop policy if exists "internal members insert" on public.%I', t);
    execute format('drop policy if exists "internal members update" on public.%I', t);
    execute format('drop policy if exists "internal members delete" on public.%I', t);

    execute format(
      'create policy "internal members read" on public.%I for select to authenticated using (public.is_internal_member(organization_id))',
      t
    );
    execute format(
      'create policy "internal members insert" on public.%I for insert to authenticated with check (public.is_internal_member(organization_id))',
      t
    );
    execute format(
      'create policy "internal members update" on public.%I for update to authenticated using (public.is_internal_member(organization_id)) with check (public.is_internal_member(organization_id))',
      t
    );
    execute format(
      'create policy "internal members delete" on public.%I for delete to authenticated using (public.is_internal_member(organization_id))',
      t
    );
  end loop;
end $$;

-- 3. Bestaande gegevens overnemen ---------------------------------------------
--
-- Veilig omzetten: een waarde die geen geldig getal of geldige datum is,
-- wordt de standaardwaarde in plaats van dat de migratie stopt.

create or replace function pg_temp.safe_numeric(value text, fallback numeric)
returns numeric
language sql
immutable
as $$
  select case
    when value ~ '^\s*-?\d+(\.\d+)?\s*$' then value::numeric
    else fallback
  end;
$$;

create or replace function pg_temp.safe_date(value text)
returns date
language sql
immutable
as $$
  select case
    when value ~ '^\d{4}-\d{2}-\d{2}$' then value::date
    else null
  end;
$$;

create or replace function pg_temp.safe_timestamp(value text)
returns timestamptz
language plpgsql
immutable
as $$
begin
  return coalesce(nullif(value, '')::timestamptz, now());
exception when others then
  return now();
end;
$$;

create or replace function pg_temp.is_json_array(value text)
returns boolean
language plpgsql
immutable
as $$
begin
  return jsonb_typeof(value::jsonb) = 'array';
exception when others then
  return false;
end;
$$;

do $$
declare
  state record;
  items jsonb;
begin
  for state in
    select organization_id, storage_key, storage_value
    from public.shared_application_state
    where storage_key in (
      'fashion-erp-price-lists-v1',
      'fashion-erp-price-agreements-v1',
      'fashion-erp-scheduled-article-prices-v1',
      'fashion-erp-pricing-promotions-v1'
    )
  loop
    begin
      items := state.storage_value::jsonb;
    exception when others then
      raise notice 'Overgeslagen (geen geldige JSON): % / %',
        state.organization_id, state.storage_key;
      continue;
    end;

    if jsonb_typeof(items) <> 'array' then
      continue;
    end if;

    if state.storage_key = 'fashion-erp-price-lists-v1' then
      insert into public.price_lists (
        organization_id, id, code, name, adjustment_percentage,
        is_active, created_at, updated_at
      )
      select
        state.organization_id,
        item->>'id',
        coalesce(item->>'code', ''),
        coalesce(item->>'name', ''),
        pg_temp.safe_numeric(item->>'adjustmentPercentage', 0),
        coalesce(item->>'isActive', 'true') <> 'false',
        pg_temp.safe_timestamp(item->>'createdAt'),
        pg_temp.safe_timestamp(item->>'updatedAt')
      from jsonb_array_elements(items) item
      where coalesce(item->>'id', '') <> ''
      on conflict (organization_id, id) do nothing;

    elsif state.storage_key = 'fashion-erp-price-agreements-v1' then
      insert into public.price_agreements (
        organization_id, id, price_list_id, customer_id, product_id,
        variant_id, min_quantity, unit_price, valid_from, valid_until,
        created_at, updated_at
      )
      select
        state.organization_id,
        item->>'id',
        coalesce(item->>'priceListId', ''),
        coalesce(item->>'customerId', ''),
        coalesce(item->>'productId', ''),
        coalesce(item->>'variantId', ''),
        greatest(1, floor(pg_temp.safe_numeric(item->>'minQuantity', 1)))::integer,
        greatest(0, round(pg_temp.safe_numeric(item->>'unitPrice', 0), 2)),
        pg_temp.safe_date(item->>'validFrom'),
        pg_temp.safe_date(item->>'validUntil'),
        pg_temp.safe_timestamp(item->>'createdAt'),
        pg_temp.safe_timestamp(item->>'updatedAt')
      from jsonb_array_elements(items) item
      where coalesce(item->>'id', '') <> ''
      on conflict (organization_id, id) do nothing;

    elsif state.storage_key = 'fashion-erp-scheduled-article-prices-v1' then
      insert into public.scheduled_article_prices (
        organization_id, id, product_id, variant_id, sales_price,
        recommended_retail_price, valid_from, valid_until, note,
        is_active, created_by, created_at, updated_at
      )
      select
        state.organization_id,
        item->>'id',
        coalesce(item->>'productId', ''),
        coalesce(item->>'variantId', ''),
        greatest(0, round(pg_temp.safe_numeric(item->>'salesPrice', 0), 2)),
        greatest(0, round(pg_temp.safe_numeric(item->>'recommendedRetailPrice', 0), 2)),
        pg_temp.safe_date(item->>'validFrom'),
        pg_temp.safe_date(item->>'validUntil'),
        coalesce(item->>'note', ''),
        coalesce(item->>'isActive', 'true') <> 'false',
        coalesce(nullif(item->>'createdBy', ''), 'Daan'),
        pg_temp.safe_timestamp(item->>'createdAt'),
        pg_temp.safe_timestamp(item->>'updatedAt')
      from jsonb_array_elements(items) item
      where coalesce(item->>'id', '') <> ''
      on conflict (organization_id, id) do nothing;

    elsif state.storage_key = 'fashion-erp-pricing-promotions-v1' then
      insert into public.pricing_promotions (
        organization_id, id, name, product_id, variant_id, customer_id,
        price_list_id, discount_percentage, fixed_price, valid_from,
        valid_until, priority, is_active, created_at, updated_at
      )
      select
        state.organization_id,
        item->>'id',
        coalesce(item->>'name', ''),
        coalesce(item->>'productId', ''),
        coalesce(item->>'variantId', ''),
        coalesce(item->>'customerId', ''),
        coalesce(item->>'priceListId', ''),
        pg_temp.safe_numeric(item->>'discountPercentage', 0),
        greatest(0, round(pg_temp.safe_numeric(item->>'fixedPrice', 0), 2)),
        pg_temp.safe_date(item->>'validFrom'),
        pg_temp.safe_date(item->>'validUntil'),
        floor(pg_temp.safe_numeric(item->>'priority', 0))::integer,
        coalesce(item->>'isActive', 'true') <> 'false',
        pg_temp.safe_timestamp(item->>'createdAt'),
        pg_temp.safe_timestamp(item->>'updatedAt')
      from jsonb_array_elements(items) item
      where coalesce(item->>'id', '') <> ''
      on conflict (organization_id, id) do nothing;
    end if;
  end loop;
end $$;

-- Organisaties die nog nooit prijslijsten hebben opgeslagen, zagen in Stitch
-- de twee standaardlijsten. Die komen nu echt in de tabel, zodat de prijzen
-- gelijk blijven.
insert into public.price_lists (
  organization_id, id, code, name, adjustment_percentage, is_active,
  created_at, updated_at
)
select o.id, d.id, d.code, d.name, d.adjustment, true,
  '2026-01-01T00:00:00Z'::timestamptz, '2026-01-01T00:00:00Z'::timestamptz
from public.organizations o
cross join (
  values
    ('price-list-standard', 'STD', 'Standaard verkoopprijzen', 0::numeric),
    ('price-list-partner', 'PRT', 'Partnerprijzen', -5::numeric)
) as d(id, code, name, adjustment)
where not exists (
  select 1
  from public.shared_application_state s
  where s.organization_id = o.id
    and s.storage_key = 'fashion-erp-price-lists-v1'
    and pg_temp.is_json_array(s.storage_value)
)
on conflict (organization_id, id) do nothing;
