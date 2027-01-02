-- Voorraadmutaties alleen voor medewerkers van het eigen bedrijf.
--
-- De eerste policies op deze tabel golden voor iedere ingelogde gebruiker
-- ("using (true)"). Daardoor kon een klant uit de klantomgeving, of een
-- gebruiker van een ander bedrijf, alle mutaties lezen, wijzigen en
-- verwijderen.
--
-- Mutaties zijn een logboek: Stitch leest ze en voegt toe, maar wijzigt of
-- verwijdert ze nooit. Daarvoor is dus geen policy. Verdwijnt een variant,
-- dan ruimt de database de mutaties zelf op (on delete cascade).
--
-- De gegevens zelf veranderen niet. Opnieuw uitvoeren kan geen kwaad.

begin;

alter table public.inventory_movements enable row level security;

drop policy if exists "Authenticated users can view inventory movements" on public.inventory_movements;
drop policy if exists "Authenticated users can insert inventory movements" on public.inventory_movements;
drop policy if exists "Authenticated users can update inventory movements" on public.inventory_movements;
drop policy if exists "Authenticated users can delete inventory movements" on public.inventory_movements;
drop policy if exists "internal members view inventory movements" on public.inventory_movements;
drop policy if exists "internal members add inventory movements" on public.inventory_movements;

create policy "internal members view inventory movements"
on public.inventory_movements for select to authenticated
using (public.is_internal_member(organization_id));

create policy "internal members add inventory movements"
on public.inventory_movements for insert to authenticated
with check (public.is_internal_member(organization_id));

commit;

-- Controle: dit hoort geen enkele rij te tonen.
select policyname, cmd
from pg_policies
where schemaname = 'public'
  and tablename = 'inventory_movements'
  and permissive = 'PERMISSIVE'
  and (qual = 'true' or with_check = 'true');
