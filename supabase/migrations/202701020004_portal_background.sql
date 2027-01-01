-- Klantomgeving: achtergrondfoto uit de webshop
--
-- Per bedrijf aan of uit: de eerste foto van de startpagina van de
-- Shopify-webshop als achtergrond van de inlogpagina en van Start.

alter table public.portal_settings
  add column if not exists background_from_shopify boolean not null default false;

create or replace function public.portal_background_enabled(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select s.background_from_shopify
    from public.portal_settings s
    where s.organization_id = p_organization_id and s.enabled = true
  ), false);
$$;

create or replace function public.portal_background_enabled_by_slug(p_slug text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select s.background_from_shopify
    from public.portal_settings s
    where s.slug = lower(p_slug) and s.enabled = true
  ), false);
$$;

revoke all on function public.portal_background_enabled(uuid) from public;
revoke all on function public.portal_background_enabled_by_slug(text) from public;
grant execute on function public.portal_background_enabled(uuid) to authenticated;
grant execute on function public.portal_background_enabled_by_slug(text) to anon, authenticated;

-- Klantomgeving: alle goedgekeurde foto's van één artikel, met kleur en soort
-- (packshot, model, detail, ...), zoals op een productpagina in de webshop.
-- Alleen voor een ingelogde klant van dit bedrijf, en alleen voor een
-- artikel dat in de collectie staat (actief en met open-to-buy).
create or replace function public.portal_article_images(p_organization_id uuid, p_product_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when public.portal_customer_id(p_organization_id) is null then null
    when not exists (
      select 1
      from public.products p
      where p.id = p_product_id
        and p.organization_id = p_organization_id
        and p.active = true
        and coalesce(p.profile->>'status', 'Actief') <> 'Inactief'
        and exists (
          select 1
          from public.purchase_order_lines l
          join public.purchase_orders o on o.id = l.purchase_order_id
          join public.product_variants v on v.id = l.variant_id
          where v.product_id = p.id
            and o.status::text <> 'Geannuleerd'
        )
    ) then '[]'::jsonb
    else coalesce((
      select jsonb_agg(jsonb_build_object(
        'bucket', a.storage_bucket,
        'path', a.storage_path,
        'color', coalesce(l.color_name, ''),
        'role', l.role,
        'colorPrimary', l.is_color_primary,
        'primary', l.is_primary
      ) order by
        (l.color_name is null) asc,
        l.color_name,
        l.is_color_primary desc,
        (l.role = 'PACKSHOT') desc,
        (l.role = 'MODEL') desc,
        l.is_primary desc,
        l.sort_order asc)
      from public.media_asset_links l
      join public.media_assets a on a.id = l.asset_id
      where l.organization_id = p_organization_id
        and l.entity_type = 'PRODUCT'
        and l.entity_id = p_product_id
        and a.status = 'APPROVED'
        and a.kind = 'IMAGE'
        and a.archived_at is null
    ), '[]'::jsonb)
  end;
$$;

revoke all on function public.portal_article_images(uuid, uuid) from public;
grant execute on function public.portal_article_images(uuid, uuid) to authenticated;
