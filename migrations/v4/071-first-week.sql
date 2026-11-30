-- Мастер «первые 7 дней» (план, идея 9): новый продавец по шагам доходит до
-- первой продажи. Шаги считаются по делу, а не по галочкам: есть товар, способ
-- оплаты, первый разговор, первый заказ, первая оплата. Ничего не пишет.
-- Схема только v4.

create or replace function v4.first_week(p_bot_id uuid, p_now timestamptz default now())
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object(
    'shop_created_at', s.created_at,
    'days', greatest(floor(extract(epoch from (p_now - s.created_at)) / 86400)::integer, 0) + 1,
    'products_active', (select count(*) from v4.products p
                         where p.bot_id = s.bot_id and p.status = 'active'),
    'payment_methods', (select count(*) from v4.payment_methods m
                         where m.bot_id = s.bot_id and m.active),
    'chats', exists (select 1 from v4.messages g
                     where g.bot_id = s.bot_id and g.direction = 'in' and g.mode = 'live'),
    'orders', exists (select 1 from v4.orders o where o.bot_id = s.bot_id),
    'first_paid_at', (select min(o.created_at) from v4.orders o
                      where o.bot_id = s.bot_id and v4.order_paid_minor(o.id, o.currency) > 0))
  from v4.shops s
  where s.bot_id = p_bot_id
$$;

revoke all on function v4.first_week(uuid, timestamptz) from public, anon, authenticated;
grant execute on function v4.first_week(uuid, timestamptz) to service_role, tenant_bot;

-- Проверка (должна вернуть 1):
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname = 'first_week';
