-- v4/046: выгрузка в Excel для v4 (модуль excel_export включён у 10 из 11 магазинов,
-- опись 03.12). Заказы за период и база покупателей страницами по курсору
-- (created_at, id) — код собирает все страницы, ничего не обрезается молча.
-- cursor_at — момент текстом с микросекундами: Date в JS их теряет, и курсор
-- по нему пропускал строки, созданные в ту же миллисекунду.
-- Границы периода приходят моментами UTC (день магазина считает код по его поясу).
-- Схема только v4.

create or replace function v4.orders_export(
  p_bot_id uuid, p_from timestamptz default null, p_to timestamptz default null,
  p_after_at timestamptz default null, p_after_id uuid default null, p_limit integer default 500
) returns table (
  order_id uuid, no bigint, created_at timestamptz, status text, pay_kind text,
  currency text, total_minor bigint, paid_minor bigint, due_minor bigint, money_state text,
  buyer_name text, country text, contacts text, items text, step text, tracking text,
  cursor_at text
) language sql stable security invoker set search_path = v4, pg_temp as $$
  select o.id, o.no, o.created_at, o.status, o.pay_kind,
         m.currency, m.total_minor, m.paid_minor, m.due_minor, m.money_state,
         b.name, o.country,
         (select string_agg(c.channel || ':' || c.external_id, ', ' order by c.channel, c.external_id)
            from v4.buyer_channels c where c.bot_id = p_bot_id and c.buyer_id = o.buyer_id),
         (select string_agg(i.title, ', ' order by i.id)
            from v4.order_items i where i.bot_id = p_bot_id and i.order_id = o.id),
         v4.order_step(p_bot_id, o.id),
         (select coalesce(s.number, s.url) from v4.shipments s
           where s.bot_id = p_bot_id and s.order_id = o.id order by s.id desc limit 1),
         o.created_at::text
  from v4.orders o
  join v4.order_money m on m.order_id = o.id and m.bot_id = o.bot_id
  left join v4.buyers b on b.bot_id = o.bot_id and b.id = o.buyer_id
  where o.bot_id = p_bot_id
    and (p_from is null or o.created_at >= p_from)
    and (p_to is null or o.created_at <= p_to)
    and (p_after_at is null
         or (o.created_at, o.id) < (p_after_at, coalesce(p_after_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
  order by o.created_at desc, o.id desc
  limit least(greatest(coalesce(p_limit, 500), 1), 1000)
$$;

create or replace function v4.buyers_export(
  p_bot_id uuid, p_after_at timestamptz default null, p_after_id uuid default null,
  p_limit integer default 500
) returns table (
  buyer_id uuid, created_at timestamptz, name text, country text, language text,
  contacts text, orders bigint, paid_orders bigint, last_order_at timestamptz,
  cursor_at text
) language sql stable security invoker set search_path = v4, pg_temp as $$
  select b.id, b.created_at, b.name, b.country, b.language,
         (select string_agg(c.channel || ':' || c.external_id, ', ' order by c.channel, c.external_id)
            from v4.buyer_channels c where c.bot_id = p_bot_id and c.buyer_id = b.id),
         (select count(*) from v4.orders o where o.bot_id = p_bot_id and o.buyer_id = b.id),
         (select count(*) from v4.orders o
            join v4.order_money m on m.order_id = o.id and m.bot_id = o.bot_id
           where o.bot_id = p_bot_id and o.buyer_id = b.id and m.money_state in ('paid', 'overpaid')),
         (select max(o.created_at) from v4.orders o where o.bot_id = p_bot_id and o.buyer_id = b.id),
         b.created_at::text
  from v4.buyers b
  where b.bot_id = p_bot_id
    and (p_after_at is null
         or (b.created_at, b.id) < (p_after_at, coalesce(p_after_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
  order by b.created_at desc, b.id desc
  limit least(greatest(coalesce(p_limit, 500), 1), 1000)
$$;

revoke all on function
  v4.orders_export(uuid, timestamptz, timestamptz, timestamptz, uuid, integer),
  v4.buyers_export(uuid, timestamptz, uuid, integer)
  from public, anon, authenticated;
grant execute on function
  v4.orders_export(uuid, timestamptz, timestamptz, timestamptz, uuid, integer),
  v4.buyers_export(uuid, timestamptz, uuid, integer)
  to service_role, tenant_bot;

-- Проверка (должна вернуть 2):
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('orders_export', 'buyers_export');
