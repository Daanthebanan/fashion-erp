-- Kleur per foto (AI Studio en Media Center).
--
-- color_id   = id van de kleur in de stamgegevens (shared_application_state,
--              'stitch-master-data-v1' > colorFamilies). Blijft gelijk als de
--              kleur wordt hernoemd. Leeg als de kleur geen stamkleur is.
-- color_name = naam op het moment van kiezen; bij hernoemen bijgewerkt.
-- color_key  = vaste sleutel om foto's van dezelfde kleur te vergelijken.
--
-- Bestaande foto's houden een lege kleur; er wordt niets ingevuld of geraden.
-- is_primary (hoofdfoto van het artikel) verandert niet.

begin;

alter table public.ai_studio_jobs
  add column if not exists color_id text,
  add column if not exists color_name text,
  add column if not exists is_color_primary boolean not null default false,
  add column if not exists color_key text generated always as (
    coalesce(nullif(btrim(color_id), ''), nullif(lower(btrim(color_name)), ''))
  ) stored;

alter table public.media_asset_links
  add column if not exists color_id text,
  add column if not exists color_name text,
  add column if not exists is_color_primary boolean not null default false,
  add column if not exists color_key text generated always as (
    coalesce(nullif(btrim(color_id), ''), nullif(lower(btrim(color_name)), ''))
  ) stored;

-- Een hoofdfoto per kleur kan alleen bij een ingevulde kleur.
alter table public.media_asset_links
  drop constraint if exists media_asset_links_color_primary_check;
alter table public.media_asset_links
  add constraint media_asset_links_color_primary_check
  check (not is_color_primary or color_key is not null);

create unique index if not exists media_asset_links_color_primary_idx
  on public.media_asset_links (
    organization_id, entity_type, entity_id, role, color_key
  )
  where is_color_primary;

create index if not exists ai_studio_jobs_article_color_idx
  on public.ai_studio_jobs (organization_id, article_id, color_key);

commit;

-- PostgREST de nieuwe kolommen direct laten zien.
notify pgrst, 'reload schema';
