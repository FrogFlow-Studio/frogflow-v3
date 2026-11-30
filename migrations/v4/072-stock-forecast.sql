-- Прогноз «кончается» (план, идея 32): по продажам за последние p_days дней —
-- на сколько дней хватит остатка. Продавец заказывает заранее и не теряет
-- продажи. Порог low_at (033) остаётся: он про штуки, прогноз — про дни.
-- Только чтение. Схема только v4.

create or replace function v4.stock_forecast(
  p_bot_id uuid, p_days integer default 28, p_now timestamptz default now()
) returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  with lim as (select least(greatest(coalesce(p_days, 28), 7), 90) as d),
  per as (
    select p.id, p.title,
      (select coalesce(sum(m.delta), 0)::integer from v4.stock_moves m
        where m.bot_id = p.bot_id and m.product_id = p.id and m.created_at <= p_now) as on_hand,
      (select coalesce(-sum(m.delta), 0)::integer from v4.stock_moves m
        where m.bot_id = p.bot_id and m.product_id = p.id and m.reason = 'sale'
          and m.created_at > p_now - make_interval(days => (select d from lim))
          and m.created_at <= p_now) as sold
    from v4.products p
    where p.bot_id = p_bot_id and p.status = 'active' and p.track_stock
  )
  select jsonb_build_object(
    'days', (select d from lim),
    'rows', coalesce(jsonb_agg(jsonb_build_object(
        'product_id', r.id, 'title', r.title, 'on_hand', r.on_hand, 'sold', r.sold,
        'days_left', floor(greatest(r.on_hand, 0)::numeric * (select d from lim) / r.sold)::integer)
      order by floor(greatest(r.on_hand, 0)::numeric * (select d from lim) / r.sold), r.id), '[]'::jsonb))
  from per r
  where r.sold > 0
$$;

revoke all on function v4.stock_forecast(uuid, integer, timestamptz) from public, anon, authenticated;
grant execute on function v4.stock_forecast(uuid, integer, timestamptz) to service_role, tenant_bot;

-- Проверка (должна вернуть 1):
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname = 'stock_forecast';
