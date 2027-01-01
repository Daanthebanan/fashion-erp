-- Klantomgeving: naam, logo en contactgegevens uit de Bedrijfsinstellingen
--
-- De bedrijfsinstellingen staan in company_settings.settings onder "company"
-- (naam, handelsnaam, logo, e-mail, telefoon, website). De functies uit
-- 202701020001 keken op het hoogste niveau en vonden ze daardoor niet.
--
-- Naam in de klantomgeving, in deze volgorde:
-- 1. "Naam in de klantomgeving" bij Instellingen -> Klantomgeving, als ingevuld
-- 2. de handelsnaam uit de Bedrijfsinstellingen
-- 3. de bedrijfsnaam uit de Bedrijfsinstellingen
-- 4. de naam van de organisatie

create or replace function public.portal_company_value(p_settings jsonb, p_key text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    nullif(p_settings->'company'->>p_key, ''),
    nullif(p_settings->>p_key, ''),
    ''
  );
$$;

create or replace function public.portal_display_name(p_organization_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    nullif(s.display_name, ''),
    nullif(public.portal_company_value(cs.settings, 'tradeName'), ''),
    nullif(public.portal_company_value(cs.settings, 'name'), ''),
    o.name::text
  )
  from public.organizations o
  left join public.portal_settings s on s.organization_id = o.id
  left join public.company_settings cs on cs.organization_id = o.id
  where o.id = p_organization_id;
$$;

create or replace function public.portal_memberships()
returns table (
  organization_id uuid,
  organization_name text,
  slug text,
  display_name text,
  customer_id uuid,
  customer_name text,
  language text
)
language sql
stable
security definer
set search_path = ''
as $$
  select u.organization_id,
    o.name::text,
    s.slug,
    public.portal_display_name(u.organization_id),
    u.customer_id,
    c.company_name,
    u.language
  from public.customer_portal_users u
  join public.organizations o on o.id = u.organization_id
  join public.portal_settings s on s.organization_id = u.organization_id
  join public.customers c on c.id = u.customer_id
  where u.user_id = (select auth.uid())
    and u.active = true
    and s.enabled = true
    and c.active = true
  order by 4;
$$;

create or replace function public.portal_branding(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'slug', s.slug,
    'name', public.portal_display_name(s.organization_id),
    'logo', public.portal_company_value(cs.settings, 'logoDataUrl')
  )
  from public.portal_settings s
  left join public.company_settings cs on cs.organization_id = s.organization_id
  where s.slug = lower(p_slug)
    and s.enabled = true;
$$;

create or replace function public.portal_profile(p_organization_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select public.portal_customer_id(p_organization_id) as customer_id
  )
  select jsonb_build_object(
    'organization', jsonb_build_object(
      'id', o.id,
      'name', public.portal_display_name(p_organization_id),
      'slug', s.slug,
      'logo', public.portal_company_value(cs.settings, 'logoDataUrl'),
      'email', public.portal_company_value(cs.settings, 'email'),
      'phone', public.portal_company_value(cs.settings, 'phone'),
      'website', public.portal_company_value(cs.settings, 'website')
    ),
    'settings', jsonb_build_object(
      'maxVisiblePerSize', s.max_visible_per_size,
      'shippingFreeFrom', s.shipping_free_from,
      'shippingCosts', s.shipping_costs
    ),
    'customer', jsonb_build_object(
      'id', c.id,
      'pricingId', coalesce(c.legacy_id, c.id::text),
      'customerNumber', c.customer_number,
      'companyName', c.company_name,
      'contactPerson', coalesce(c.contact_person, ''),
      'email', coalesce(c.email, ''),
      'phone', coalesce(c.phone, ''),
      'street', coalesce(c.profile->>'street', ''),
      'houseNumber', coalesce(c.profile->>'houseNumber', ''),
      'houseNumberAddition', coalesce(c.profile->>'houseNumberAddition', ''),
      'postalCode', coalesce(c.profile->>'postalCode', ''),
      'city', coalesce(c.city, ''),
      'country', coalesce(c.profile->>'country', c.country_code, ''),
      'deliveryAddress', case when c.profile->>'useDifferentDeliveryAddress' = 'true' then jsonb_build_object(
        'street', coalesce(c.profile->>'deliveryStreet', ''),
        'houseNumber', coalesce(c.profile->>'deliveryHouseNumber', ''),
        'houseNumberAddition', coalesce(c.profile->>'deliveryHouseNumberAddition', ''),
        'postalCode', coalesce(c.profile->>'deliveryPostalCode', ''),
        'city', coalesce(c.profile->>'deliveryCity', ''),
        'country', coalesce(c.profile->>'deliveryCountry', '')
      ) else null end,
      'chamberOfCommerceNumber', coalesce(c.chamber_of_commerce_number, ''),
      'vatNumber', coalesce(c.vat_number, ''),
      'paymentDays', c.payment_days,
      'priceListId', coalesce(nullif(c.profile->>'priceListId', ''), 'price-list-standard'),
      'discountPercentage', case
        when jsonb_typeof(c.profile->'discountPercentage') = 'number' then (c.profile->>'discountPercentage')::numeric
        when c.profile->>'discountPercentage' ~ '^\s*\d+(\.\d+)?\s*$' then (c.profile->>'discountPercentage')::numeric
        else 0 end
    )
  )
  from me
  join public.customers c on c.id = me.customer_id
  join public.organizations o on o.id = p_organization_id
  join public.portal_settings s on s.organization_id = p_organization_id
  left join public.company_settings cs on cs.organization_id = p_organization_id;
$$;

revoke all on function public.portal_display_name(uuid) from public;
grant execute on function public.portal_display_name(uuid) to anon, authenticated;
grant execute on function public.portal_company_value(jsonb, text) to anon, authenticated;
