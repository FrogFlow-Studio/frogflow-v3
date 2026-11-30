-- Замер скорости ответа бота (план, неделя 3, идея 35): за последние p_days дней
-- (1..90) — сколько ответов бота и за сколько он отвечает. Время ответа — от записи
-- первого ещё не отвеченного входящего покупателя до записи ответа бота (ответ
-- пишется в журнал перед отправкой, 017 record_reply): это время работы бота, без
-- доставки мессенджером. Только настоящие разговоры (mode live). Ответ продавца
-- руками сбрасывает ожидание, но в замер бота не входит.
-- Итог: {days, replies, median_ms, p90_ms, over_10s, model, fallback}. Только чтение.
-- Схема только v4.

create or replace function v4.reply_speed(
  p_bot_id uuid, p_days integer default 7, p_now timestamptz default now()
) returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  with lim as (select least(greatest(coalesce(p_days, 7), 1), 90) as d),
  outs as (
    select o.id, o.buyer_id, o.source, o.created_at
    from v4.messages o
    where o.bot_id = p_bot_id and o.mode = 'live' and o.direction = 'out' and o.author = 'bot'
      and o.created_at >= p_now - make_interval(days => (select d from lim))
      and o.created_at <= p_now
  ),
  pairs as (
    select o.source,
      extract(epoch from (o.created_at - (
        select i.created_at from v4.messages i
        where i.bot_id = p_bot_id and i.buyer_id = o.buyer_id and i.mode = 'live'
          and i.direction = 'in' and i.id < o.id
          and i.id > coalesce((
            select max(p.id) from v4.messages p
            where p.bot_id = p_bot_id and p.buyer_id = o.buyer_id and p.mode = 'live'
              and p.direction = 'out' and p.id < o.id), 0)
        order by i.id limit 1))) * 1000 as ms
    from outs o
  ),
  ok as (select * from pairs where ms is not null and ms >= 0)
  select jsonb_build_object(
    'days', (select d from lim),
    'replies', (select count(*) from ok),
    'median_ms', (select round(percentile_cont(0.5) within group (order by ms))::bigint from ok),
    'p90_ms', (select round(percentile_cont(0.9) within group (order by ms))::bigint from ok),
    'over_10s', (select count(*) from ok where ms > 10000),
    'model', (select count(*) from ok where source = 'model'),
    'fallback', (select count(*) from ok where source = 'fallback'))
$$;

revoke all on function v4.reply_speed(uuid, integer, timestamptz) from public, anon, authenticated;
grant execute on function v4.reply_speed(uuid, integer, timestamptz) to service_role, tenant_bot;

-- Проверка (должна вернуть 1):
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname = 'reply_speed';
