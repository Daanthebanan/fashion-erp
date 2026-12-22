-- Model Studio: modelfoto's kunnen afkeuren.
-- Afgekeurde foto's blijven bewaard en kunnen worden teruggezet.

alter table public.ai_studio_jobs
  drop constraint if exists ai_studio_jobs_asset_status_check;

alter table public.ai_studio_jobs
  add constraint ai_studio_jobs_asset_status_check
  check (asset_status in ('CONCEPT', 'APPROVED', 'REJECTED'));
