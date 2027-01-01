-- Orderportal-links in Supabase
--
-- De orderportal (/portal/order/[token]: een klant bekijkt en tekent één
-- orderbevestiging met een code uit de mail) bewaarde zijn gegevens in een
-- bestand op de server (.stitch-data/customer-portals.json). Op Vercel blijft
-- zo'n bestand niet bewaard. Vanaf nu staan de links in deze tabel.
--
-- Interne medewerkers zien en maken links van hun eigen organisatie. De
-- klant zelf heeft geen account: de openbare routes gebruiken op de server
-- de service-rolsleutel en zoeken de link op via het token. De code-hash en
-- de PDF verlaten de server nooit zonder geldige code.

create table if not exists public.customer_portal_links (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null
    references public.organizations(id) on delete cascade,
  token text not null unique,
  verification_code_hash text not null,
  status text not null default 'Aangemaakt'
    check (status in ('Aangemaakt', 'Bekeken', 'Goedgekeurd', 'Verlopen', 'Ingetrokken')),
  order_id text not null,
  order_number text not null default '',
  order_snapshot jsonb not null,
  company_snapshot jsonb not null,
  pdf_filename text not null default '',
  pdf_base64 text not null,
  document_hash text not null,
  approval jsonb,
  viewed_at timestamptz,
  pdf_downloaded_at timestamptz,
  expires_at timestamptz not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists customer_portal_links_order_idx
  on public.customer_portal_links(organization_id, order_id);

alter table public.customer_portal_links enable row level security;

drop policy if exists "internal members read portal links" on public.customer_portal_links;
create policy "internal members read portal links"
on public.customer_portal_links for select to authenticated
using (public.is_internal_member(organization_id));

drop policy if exists "internal members create portal links" on public.customer_portal_links;
create policy "internal members create portal links"
on public.customer_portal_links for insert to authenticated
with check (public.is_internal_member(organization_id));

drop policy if exists "internal members update portal links" on public.customer_portal_links;
create policy "internal members update portal links"
on public.customer_portal_links for update to authenticated
using (public.is_internal_member(organization_id))
with check (public.is_internal_member(organization_id));

drop policy if exists "internal members delete portal links" on public.customer_portal_links;
create policy "internal members delete portal links"
on public.customer_portal_links for delete to authenticated
using (public.is_internal_member(organization_id));
