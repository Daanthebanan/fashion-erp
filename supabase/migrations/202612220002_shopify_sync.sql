-- Shopify-koppeling, fase 1: artikelen en voorraad van Stitch naar Shopify.
--
-- shopify_product_links / shopify_variant_links onthouden welk Shopify-product
-- en welke Shopify-variant bij een Stitch-artikel en -variant horen, zodat een
-- synchronisatie bijwerkt in plaats van dubbel aanmaakt. De SKU blijft de
-- sleutel: zonder koppeling zoekt de sync eerst in Shopify op SKU.
--
-- shopify_sync_runs is het logboek: elke proefrun en elke echte run.
--
-- Alleen eigenaar en administrator mogen deze tabellen lezen en schrijven.

create table if not exists public.shopify_product_links (
  organization_id uuid not null
    references public.organizations(id) on delete cascade,
  product_id uuid not null
    references public.products(id) on delete cascade,
  shopify_product_id text not null,
  shopify_handle text,
  -- Stitch media_assets.id -> Shopify MediaImage-id
  media_map jsonb not null default '{}'::jsonb,
  last_synced_at timestamptz not null default now(),
  primary key (organization_id, product_id),
  unique (organization_id, shopify_product_id)
);

create table if not exists public.shopify_variant_links (
  organization_id uuid not null
    references public.organizations(id) on delete cascade,
  variant_id uuid not null
    references public.product_variants(id) on delete cascade,
  shopify_product_id text not null,
  shopify_variant_id text not null,
  shopify_inventory_item_id text not null,
  last_quantity integer,
  last_synced_at timestamptz not null default now(),
  primary key (organization_id, variant_id),
  unique (organization_id, shopify_variant_id)
);

create table if not exists public.shopify_sync_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null
    references public.organizations(id) on delete cascade,
  kind text not null check (kind in ('products', 'inventory')),
  dry_run boolean not null default true,
  status text not null default 'running'
    check (status in ('running', 'success', 'partial', 'failed')),
  summary jsonb not null default '{}'::jsonb,
  log jsonb not null default '[]'::jsonb,
  started_by uuid references auth.users(id),
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists shopify_sync_runs_org_started_idx
  on public.shopify_sync_runs (organization_id, started_at desc);

alter table public.shopify_product_links enable row level security;
alter table public.shopify_variant_links enable row level security;
alter table public.shopify_sync_runs enable row level security;

create policy "admins manage shopify product links"
on public.shopify_product_links
for all
using (public.has_organization_role(organization_id, array['owner', 'admin']::public.organization_role[]))
with check (public.has_organization_role(organization_id, array['owner', 'admin']::public.organization_role[]));

create policy "admins manage shopify variant links"
on public.shopify_variant_links
for all
using (public.has_organization_role(organization_id, array['owner', 'admin']::public.organization_role[]))
with check (public.has_organization_role(organization_id, array['owner', 'admin']::public.organization_role[]));

create policy "admins manage shopify sync runs"
on public.shopify_sync_runs
for all
using (public.has_organization_role(organization_id, array['owner', 'admin']::public.organization_role[]))
with check (public.has_organization_role(organization_id, array['owner', 'admin']::public.organization_role[]));
