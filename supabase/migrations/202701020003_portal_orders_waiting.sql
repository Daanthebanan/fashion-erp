-- Klantomgeving: "Wacht op levering" bij een order
--
-- Per orderregel ook het aantal dat nog niet op voorraad is (besteld min
-- geleverd min gereserveerd) en de verwachte datum waarop het bij het bedrijf
-- binnenkomt. Die datum komt uit de inkooporders voor dezelfde variant die
-- nog niet (helemaal) zijn ontvangen: de eerstvolgende verwachte leverdatum,
-- of als die al voorbij is de laatst bekende.

create or replace function public.portal_orders(p_organization_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select public.portal_customer_id(p_organization_id) as customer_id
  ),
  incoming as (
    select l.variant_id,
      min(o.expected_delivery_date) filter (where o.expected_delivery_date >= current_date) as next_date,
      max(o.expected_delivery_date) as last_date
    from public.purchase_order_lines l
    join public.purchase_orders o on o.id = l.purchase_order_id
    where o.organization_id = p_organization_id
      and o.status not in ('Geannuleerd', 'Ontvangen', 'Concept')
      and l.received_quantity < l.ordered_quantity
    group by l.variant_id
  )
  select case when (select customer_id from me) is null then null else
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id,
        'orderNumber', o.order_number,
        'orderDate', o.order_date,
        'requestedDeliveryDate', o.requested_delivery_date,
        'status', o.status::text,
        'subtotal', o.subtotal,
        'vat', o.vat,
        'total', o.total,
        'lines', coalesce((
          select jsonb_agg(jsonb_build_object(
            'productCode', p.product_code,
            'productName', p.name,
            'color', coalesce(v.color, ''),
            'size', coalesce(v.size, ''),
            'quantity', l.quantity,
            'deliveredQuantity', l.delivered_quantity,
            'reservedQuantity', l.reserved_quantity,
            'waitingQuantity', greatest(l.quantity - l.delivered_quantity - l.reserved_quantity, 0),
            'expectedDate', case
              when l.quantity - l.delivered_quantity - l.reserved_quantity > 0
                then coalesce(i.next_date, i.last_date)
              else null end,
            'unitPrice', l.unit_price,
            'discountPercentage', l.discount_percentage,
            'lineTotal', l.line_total
          ) order by p.product_code, v.color, v.size)
          from public.sales_order_lines l
          join public.product_variants v on v.id = l.variant_id
          join public.products p on p.id = v.product_id
          left join incoming i on i.variant_id = l.variant_id
          where l.sales_order_id = o.id
        ), '[]'::jsonb),
        'deliveries', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', d.id,
            'deliveryNumber', d.delivery_number,
            'deliveryDate', d.delivery_date,
            'quantity', (select coalesce(sum(dl.quantity), 0)
                         from public.sales_delivery_lines dl
                         where dl.sales_delivery_id = d.id)
          ) order by d.delivery_date desc)
          from public.sales_deliveries d
          where d.sales_order_id = o.id
        ), '[]'::jsonb)
      ) order by o.order_date desc, o.order_number desc)
      from public.sales_orders o
      where o.organization_id = p_organization_id
        and o.customer_id = (select customer_id from me)
        and o.status::text <> 'Concept'
    ), '[]'::jsonb)
  end;
$$;
