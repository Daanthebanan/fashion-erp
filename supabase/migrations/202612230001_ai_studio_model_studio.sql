-- Model Studio: vaste modellen per organisatie en fotoshoot-opdrachten
-- (MODEL_SHOT) die een outfit van één of meer artikelen dragen.
--
-- Referentiefoto's van modellen staan in de bestaande bucket 'ai-studio'
-- onder {organization_id}/models/{model_id}/..., zodat de bestaande
-- storage-policies van die bucket gelden.

create table if not exists public.ai_studio_models (
  id uuid primary key default gen_random_uuid(),

  organization_id uuid not null
    references public.organizations(id)
    on delete cascade,

  name text not null,
  description text not null default '',

  reference_bucket text,
  reference_path text,
  reference_file_name text,
  reference_mime_type text,

  active boolean not null default true,

  created_by uuid
    references auth.users(id)
    on delete set null,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists ai_studio_models_organization_idx
  on public.ai_studio_models (organization_id, active, name);

alter table public.ai_studio_models
  enable row level security;

-- Alleen de binnendienst; agenten zien niets van AI Studio.
drop policy if exists "Internal members can read AI models" on public.ai_studio_models;
create policy "Internal members can read AI models"
on public.ai_studio_models
for select
to authenticated
using (public.is_internal_member(organization_id));

drop policy if exists "Internal members can insert AI models" on public.ai_studio_models;
create policy "Internal members can insert AI models"
on public.ai_studio_models
for insert
to authenticated
with check (public.is_internal_member(organization_id));

drop policy if exists "Internal members can update AI models" on public.ai_studio_models;
create policy "Internal members can update AI models"
on public.ai_studio_models
for update
to authenticated
using (public.is_internal_member(organization_id))
with check (public.is_internal_member(organization_id));

drop policy if exists "Internal members can delete AI models" on public.ai_studio_models;
create policy "Internal members can delete AI models"
on public.ai_studio_models
for delete
to authenticated
using (public.is_internal_member(organization_id));

-- Fotoshoot-gegevens op de AI-opdracht. article_id blijft het eerste
-- artikel van de outfit (voor versienummers en groepering); outfit_articles
-- bevat alle artikelen: [{ "id", "code", "name" }].
alter table public.ai_studio_jobs
  add column if not exists model_id uuid
    references public.ai_studio_models(id)
    on delete set null,
  add column if not exists shoot_id uuid,
  add column if not exists pose text,
  add column if not exists shoot_location text,
  add column if not exists outfit_articles jsonb
    not null default '[]'::jsonb,
  add column if not exists source_job_ids uuid[]
    not null default '{}';

create index if not exists ai_studio_jobs_shoot_idx
  on public.ai_studio_jobs (organization_id, shoot_id)
  where shoot_id is not null;
