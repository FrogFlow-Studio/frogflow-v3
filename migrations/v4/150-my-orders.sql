-- v4/150: «Мои заказы» в чате (вопрос 16, 13.12; быстрый вопрос Instagram IB:orders,
-- как v3 ice breakers). Раньше подсказка открывала каталог: списка заказов в
-- чате v4 не было. buyer_recent_orders — последние 3 заказа покупателя (без
-- пробных) с состоянием для одной строки: ждёт оплаты, оплачен частично, чек на
-- проверке, оплачен, выдан, отменён, истёк. Схема только v4.

create or replace function v4.buyer_recent_orders(p_bot_id uuid, p_buyer_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id, 'no', q.no, 'total_minor', q.total_minor, 'currency', q.currency,
      'state', q.state) order by q.created_at desc, q.id desc), '[]'::jsonb)
  from (
    select o.id, o.no, o.total_minor, o.currency, o.created_at,
      case
        when o.status = 'fulfilled' then 'fulfilled'
        when o.status = 'cancelled' then 'cancelled'
        when o.status = 'expired' then 'expired'
        when exists (select 1 from v4.receipts r where r.order_id = o.id and r.status = 'waiting')
          then 'review'
        when m.money_state in ('paid', 'overpaid') then 'paid'
        when m.money_state = 'partial' then 'partial'
        else 'unpaid' end as state
    from v4.orders o
    join v4.order_money m on m.order_id = o.id
    where o.bot_id = p_bot_id and o.buyer_id = p_buyer_id and not o.is_test
    order by o.created_at desc, o.id desc
    limit 3
  ) q
$$;

revoke all on function v4.buyer_recent_orders(uuid, uuid) from public, anon, authenticated;
grant execute on function v4.buyer_recent_orders(uuid, uuid) to service_role, tenant_bot;

select v4.bump_schema(150);

-- Проверка (должно вернуть 150 и 1):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'v4' and p.proname = 'buyer_recent_orders';
