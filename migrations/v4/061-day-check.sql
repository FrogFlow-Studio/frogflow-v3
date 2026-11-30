-- Сверка дня (план, неделя 5, идея 20): «пришло / по заказам / разница» за день по
-- поясу магазина, отдельно по валютам. Пришло — оплаты книги продаж за день
-- (payment, legacy_unconfirmed, correction); по заказам — сколько этим заказам
-- оставалось доплатить на начало дня (в валюте заказа). Возвраты и чарджбэки дня —
-- отдельной строкой, в разницу не входят. Пробные заказы не считаются.
-- Строки расхождений: short (пришло меньше остатка), over (больше), other_currency
-- (оплата не в валюте заказа), cancelled (оплата по отменённому заказу), no_order
-- (оплата без заказа). Строк — до p_limit (1..200), lines_total — сколько всего.
-- p_day null — сегодня по поясу магазина. Только чтение. Схема только v4.

create or replace function v4.day_check(
  p_bot_id uuid, p_day date, p_limit integer default 100
) returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  with shop as (
    select s.timezone from v4.shops s where s.bot_id = p_bot_id
  ),
  d as (
    select coalesce(p_day, (now() at time zone sh.timezone)::date) as day from shop sh
  ),
  b as (
    select (d.day::timestamp at time zone sh.timezone) as t0,
           ((d.day + 1)::timestamp at time zone sh.timezone) as t1
    from shop sh cross join d
  ),
  e as (
    select l.*, o.currency as order_currency, o.total_minor, o.status as order_status, o.no
    from v4.ledger l
    cross join b
    left join v4.orders o on o.bot_id = l.bot_id and o.id = l.order_id
    where l.bot_id = p_bot_id and l.book = 'sales'
      and l.created_at >= b.t0 and l.created_at < b.t1
      and not coalesce(o.is_test, false)
  ),
  pay as (select * from e where kind in ('payment', 'legacy_unconfirmed', 'correction')),
  per_order as (
    select p.order_id, p.currency, max(p.no) as no, max(p.order_currency) as order_currency,
           max(p.total_minor) as total_minor, max(p.order_status) as order_status,
           sum(p.amount_minor)::bigint as came,
           jsonb_agg(p.external_ref order by p.id) as refs
    from pay p where p.order_id is not null
    group by p.order_id, p.currency
  ),
  exp as (
    select po.*,
      case when po.currency <> po.order_currency then 0
           else greatest(po.total_minor - coalesce((
             select sum(l.amount_minor) from v4.ledger l cross join b
             where l.order_id = po.order_id and l.currency = po.order_currency
               and l.kind in ('payment', 'legacy_unconfirmed', 'refund', 'chargeback', 'correction')
               and l.created_at < b.t0), 0), 0)
      end::bigint as expected
    from per_order po
  ),
  lines as (
    select case when x.currency <> x.order_currency then 'other_currency'
                when x.order_status = 'cancelled' then 'cancelled'
                when x.came < x.expected then 'short'
                else 'over' end as kind,
           x.order_id, x.no, x.currency, x.came, x.expected, x.refs, lpad(x.no::text, 20, '0') as sort_key
    from exp x
    where x.came <> x.expected or x.currency <> x.order_currency or x.order_status = 'cancelled'
    union all
    select 'no_order', null, null, p.currency, p.amount_minor, 0, jsonb_build_array(p.external_ref),
           'z' || lpad(p.id::text, 20, '0')
    from pay p where p.order_id is null
  ),
  cur as (
    select c.currency,
      coalesce((select sum(p.amount_minor) from pay p where p.currency = c.currency), 0)::bigint as came,
      coalesce((select sum(x.expected) from exp x where x.currency = c.currency), 0)::bigint as expected,
      coalesce((select sum(r.amount_minor) from e r
                 where r.currency = c.currency and r.kind in ('refund', 'chargeback')), 0)::bigint as refunds
    from (select distinct currency from e) c
  ),
  lim as (select least(greatest(coalesce(p_limit, 100), 1), 200) as n)
  select case when not exists (select 1 from shop) then null else jsonb_build_object(
    'day', (select day from d),
    'timezone', (select timezone from shop),
    'currencies', coalesce((
      select jsonb_agg(jsonb_build_object('currency', c.currency, 'came', c.came,
               'expected', c.expected, 'diff', c.came - c.expected, 'refunds', c.refunds)
             order by c.currency)
      from cur c), '[]'::jsonb),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object('kind', l.kind, 'order_id', l.order_id, 'no', l.no,
               'currency', l.currency, 'came', l.came, 'expected', l.expected,
               'diff', l.came - l.expected, 'refs', l.refs)
             order by l.sort_key)
      from (select * from lines order by sort_key limit (select n from lim)) l), '[]'::jsonb),
    'lines_total', (select count(*) from lines)
  ) end
$$;

revoke all on function v4.day_check(uuid, date, integer) from public, anon, authenticated;
grant execute on function v4.day_check(uuid, date, integer) to service_role, tenant_bot;

-- Проверка (должна вернуть 1):
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname = 'day_check';
