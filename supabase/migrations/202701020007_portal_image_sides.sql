-- Klantomgeving: per foto ook de kant (voorkant/achterkant) en of het een
-- AI-modelfoto is, zodat per kleur alleen packshot voorkant, packshot
-- achterkant en één AI-modelfoto getoond worden.
--
-- De kant staat bij foto's uit de AI Studio op de opdracht
-- (ai_studio_jobs.pose = 'BACK' voor een achterkant); de koppeling loopt via
-- media_assets.ai_job_id.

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
        'side', case when j.pose = 'BACK' then 'BACK' else 'FRONT' end,
        'ai', a.origin = 'AI',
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
      left join public.ai_studio_jobs j on j.id = a.ai_job_id
      where l.organization_id = p_organization_id
        and l.entity_type = 'PRODUCT'
        and l.entity_id = p_product_id
        and a.status = 'APPROVED'
        and a.kind = 'IMAGE'
        and a.archived_at is null
    ), '[]'::jsonb)
  end;
$$;
