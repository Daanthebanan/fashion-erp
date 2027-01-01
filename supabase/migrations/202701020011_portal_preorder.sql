-- Klantomgeving: pre-order en op voorraad.
-- Per maat: wat er nu al ligt (inStock), of er ook besteld-maar-nog-niet-
-- binnen beschikbaar is (preOrder) en wanneer dat verwacht wordt. Alleen
-- inkoop die echt besteld is (geen concept) en een verwachte leverdatum
-- heeft, telt mee voor pre-orders.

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
  -- Binnen (ontvangen) en onderweg: alleen echt bestelde inkoop (geen
  -- concept) met een verwachte leverdatum telt als pre-order.
  purchased as (
    select l.variant_id,
      sum(coalesce(l.received_quantity, 0)) as received,
      sum(case
        when o.status::text not in ('Concept', 'Ontvangen') and o.expected_delivery_date is not null
          then greatest(l.ordered_quantity - coalesce(l.received_quantity, 0), 0)
        else 0 end) as incoming,
      min(o.expected_delivery_date) filter (
        where o.status::text not in ('Concept', 'Ontvangen')
          and o.expected_delivery_date is not null
          and l.ordered_quantity > coalesce(l.received_quantity, 0)
          and o.expected_delivery_date >= current_date) as next_date,
      max(o.expected_delivery_date) filter (
        where o.status::text not in ('Concept', 'Ontvangen')
          and o.expected_delivery_date is not null
          and l.ordered_quantity > coalesce(l.received_quantity, 0)) as last_date
    from public.purchase_order_lines l
    join public.purchase_orders o on o.id = l.purchase_order_id
    where o.organization_id = p_organization_id
      and o.status::text not in ('Geannuleerd', 'Concept')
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
      coalesce(pu.received, 0) + coalesce(pu.incoming, 0) as purchased_qty,
      greatest(coalesce(pu.received, 0) + coalesce(pu.incoming, 0) - coalesce(so.qty, 0), 0) as free_qty,
      -- Wat nu al fysiek vrij ligt (ontvangen minus verkocht).
      least(
        greatest(coalesce(pu.received, 0) - coalesce(so.qty, 0), 0),
        greatest(coalesce(pu.received, 0) + coalesce(pu.incoming, 0) - coalesce(so.qty, 0), 0)
      ) as in_stock_qty,
      coalesce(pu.next_date, pu.last_date) as expected_date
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
    left join public.ai_studio_jobs j on j.id = a.ai_job_id
    where l.organization_id = p_organization_id
      and l.entity_type = 'PRODUCT'
      and a.status = 'APPROVED'
      and a.kind = 'IMAGE'
      and a.archived_at is null
    order by l.entity_id,
      (coalesce(j.pose, '') = 'BACK') asc,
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
          'colorCode', coalesce(v.color_code, v.profile->>'colorCode', ''),
          'size', coalesce(v.size, v.profile->>'size', ''),
          'basePrice', case
            when jsonb_typeof(v.profile->'wholesalePrice') = 'number'
              and (v.profile->>'wholesalePrice')::numeric > 0
              then (v.profile->>'wholesalePrice')::numeric
            else null end,
          'available', least(v.free_qty, (select max_visible from cap)),
          'soldOut', v.free_qty <= 0,
          'purchased', v.purchased_qty > 0,
          'inStock', least(v.in_stock_qty, (select max_visible from cap)),
          'preOrder', v.free_qty > v.in_stock_qty,
          'expectedDate', case when v.free_qty > v.in_stock_qty then v.expected_date else null end
        ) order by v.color, v.size)
        from variants v
        where v.product_id = p.id
      ), '[]'::jsonb)
    ) as item
    from visible p
    left join images i on i.product_id = p.id
  ) items;
$$;
