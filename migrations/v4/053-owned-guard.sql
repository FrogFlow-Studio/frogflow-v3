-- «Купить» второй раз по уже купленному (Копилка 14.10, aliyajanaman #221/#222):
-- покупатель оплатил, получил материал и через минуту жмёт «Купить» снова — v3
-- до правки оформлял второй заказ и брал деньги дважды. Здесь: последний заказ
-- покупателя с этим цифровым товаром, если он выдан не больше трёх дней назад
-- ('fulfilled'), оплачен и ждёт выдачи ('paid') или по нему чек уже на проверке
-- ('review'). Физический товар и
-- старая выдача повтором не считаются — новый заказ, как раньше. Тестовые — нет.
create or replace function v4.owned_order(
  p_bot_id uuid, p_buyer_id uuid, p_product_id uuid, p_now timestamptz default now()
) returns jsonb
language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object('no', o.no, 'state', s.state)
  from v4.orders o
  join v4.products p on p.bot_id = p_bot_id and p.id = p_product_id and not p.physical
  cross join lateral (
    select case
      when o.status = 'fulfilled' and coalesce(
             (select max(e.created_at) from v4.order_events e
               where e.bot_id = p_bot_id and e.order_id = o.id and e.kind = 'fulfilled'),
             o.created_at) > p_now - interval '3 days' then 'fulfilled'
      when o.status = 'open' and o.total_minor > 0
           and v4.order_paid_minor(o.id, o.currency) >= o.total_minor then 'paid'
      when o.status = 'open' and exists (
             select 1 from v4.receipts r
              where r.bot_id = p_bot_id and r.order_id = o.id and r.status = 'waiting') then 'review'
    end as state
  ) s
  where o.bot_id = p_bot_id and o.buyer_id = p_buyer_id and not o.is_test
    and s.state is not null
    and exists (select 1 from v4.order_items i
                 where i.bot_id = p_bot_id and i.order_id = o.id and i.product_id = p_product_id)
  order by o.created_at desc, o.id desc
  limit 1
$$;

revoke all on function v4.owned_order(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function v4.owned_order(uuid, uuid, uuid, timestamptz) to service_role, tenant_bot;

-- Проверка (должна вернуть 1):
--   select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'v4' and proname = 'owned_order';
