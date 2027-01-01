-- Klantomgeving: naar welk adres gaat de melding van een nieuwe order
-- (bijv. sales@…). Leeg = het e-mailadres uit de Bedrijfsinstellingen.
alter table public.portal_settings
  add column if not exists order_notification_email text not null default '';
