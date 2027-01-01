-- Klantomgeving: toestemming voor mails over nieuwe collecties en promoties.
-- De klant kiest dit zelf (bij bestellen of bij Mijn gegevens) en kan het
-- altijd weer uitzetten. We bewaren wanneer de keuze is gemaakt.

alter table public.customer_portal_users
  add column if not exists marketing_opt_in boolean not null default false,
  add column if not exists marketing_opt_in_at timestamptz;
