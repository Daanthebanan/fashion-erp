-- Een agent bevestigt zijn eigen order: na het plaatsen staat die meteen op
-- Bevestigd. Ophea hoeft niets meer te bevestigen. De agent kan de order
-- daarna niet meer wijzigen (de bestaande regels blijven gelden: regels en
-- orders mag een agent alleen aanpassen zolang de order een concept is).

create or replace function public.agent_place_sales_order(p_order_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_agency uuid;
begin
  select organization_id, agency_id
    into v_org, v_agency
  from public.sales_orders
  where id = p_order_id
    and status::text = 'Concept'
    and submitted_at is null;

  if v_org is null then
    raise exception 'Order niet gevonden of al geplaatst';
  end if;

  if not public.is_agent(v_org) or v_agency is distinct from public.agent_agency_id(v_org) then
    raise exception 'Alleen de agent van deze order kan hem plaatsen';
  end if;

  update public.sales_orders
     set status = 'Bevestigd',
         submitted_at = now(),
         updated_at = now()
   where id = p_order_id;
end;
$$;

revoke all on function public.agent_place_sales_order(uuid) from public;
grant execute on function public.agent_place_sales_order(uuid) to authenticated;
