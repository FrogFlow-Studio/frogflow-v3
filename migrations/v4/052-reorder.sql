-- «Как в прошлый раз» (экзамен 02.12, 19 золотых диалогов v3): товары последнего
-- оплаченного заказа покупателя. Оплачен — выдан (fulfilled) или книга покрыла сумму;
-- неоплаченный, отменённый, просроченный и тестовый заказ повтором не служит.
-- Только действующие товары, по порядку строк заказа. Пусто — повторять нечего.
create or replace function v4.last_paid_products(p_bot_id uuid, p_buyer_id uuid)
returns jsonb
language sql stable security invoker set search_path = v4, pg_temp as $$
  with last as (
    select o.id from v4.orders o
    where o.bot_id = p_bot_id and o.buyer_id = p_buyer_id and not o.is_test
      and (o.status = 'fulfilled'
           or (o.status = 'open' and o.total_minor > 0
               and v4.order_paid_minor(o.id, o.currency) >= o.total_minor))
    order by o.created_at desc, o.id desc
    limit 1
  ), items as (
    select i.product_id, min(i.id) first_line
    from v4.order_items i
    join last on last.id = i.order_id
    join v4.products p on p.bot_id = p_bot_id and p.id = i.product_id and p.status = 'active'
    where i.bot_id = p_bot_id
    group by i.product_id
  )
  select coalesce(jsonb_agg(product_id order by first_line), '[]'::jsonb) from items
$$;

revoke all on function v4.last_paid_products(uuid, uuid) from public, anon, authenticated;
grant execute on function v4.last_paid_products(uuid, uuid) to service_role, tenant_bot;
