-- Klantomgeving: per artikel en kleur de hoofdfoto
--
-- In de collectie staat elke kleur van een artikel als eigen tegel. Deze
-- functie geeft per artikel en kleur de beste foto: eerst de hoofdfoto van
-- die kleur, dan een packshot, dan een modelfoto, dan de rest in volgorde.

create or replace function public.portal_color_images(p_organization_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.portal_customer_id(p_organization_id) is null then null else
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'productId', x.entity_id,
        'color', x.color_name,
        'bucket', x.storage_bucket,
        'path', x.storage_path
      ))
      from (
        select distinct on (l.entity_id, lower(l.color_name))
          l.entity_id, l.color_name, a.storage_bucket, a.storage_path
        from public.media_asset_links l
        join public.media_assets a on a.id = l.asset_id
        join public.products p on p.id = l.entity_id
        where l.organization_id = p_organization_id
          and l.entity_type = 'PRODUCT'
          and coalesce(l.color_name, '') <> ''
          and a.status = 'APPROVED'
          and a.kind = 'IMAGE'
          and a.archived_at is null
          and p.organization_id = p_organization_id
          and p.active = true
        order by l.entity_id, lower(l.color_name),
          l.is_color_primary desc,
          (l.role = 'PACKSHOT') desc,
          (l.role = 'MODEL') desc,
          l.is_primary desc,
          l.sort_order asc
      ) x
    ), '[]'::jsonb)
  end;
$$;

revoke all on function public.portal_color_images(uuid) from public;
grant execute on function public.portal_color_images(uuid) to authenticated;
