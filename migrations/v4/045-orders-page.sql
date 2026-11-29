-- v4/045: экран «Заказы» v4 — все заказы магазина постранично, без молчаливой
-- обрезки (list_orders отдаёт последние 50 для «Сегодня»). Курсор — (created_at, id),
-- сортировка заканчивается уникальным id. Фильтр: all, unpaid (открыт, долг),
-- ship (физический товар со складом оплачен, ещё не отдан), done (выдан: файл или
-- клуб открыт, физический — отдан), closed (отменён или просрочен). Оплаченный заказ
-- получает status 'fulfilled' сразу (004, доступ выдан), поэтому «отправить» смотрит
-- на шаг выдачи, а не на статус. p_no — поиск по номеру заказа. total — сколько всего под фильтром.
-- Схема только v4.

create or replace function v4.orders_page(
  p_bot_id uuid, p_filter text default 'all', p_no bigint default null,
  p_after_at timestamptz default null, p_after_id uuid default null, p_limit integer default 30
) returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  with base as (
    select o.id, o.no, o.status, o.created_at, o.buyer_id,
           m.currency, m.total_minor, m.paid_minor, m.due_minor, m.money_state,
           v4.order_step(p_bot_id, o.id) as step,
           exists (select 1 from v4.order_items i join v4.products p on p.id = i.product_id
                    where i.bot_id = p_bot_id and i.order_id = o.id and p.track_stock) as physical
    from v4.orders o
    join v4.order_money m on m.order_id = o.id and m.bot_id = o.bot_id
    where o.bot_id = p_bot_id
      and (p_no is null or o.no = p_no)
  ),
  picked as (
    select * from base b
    where case coalesce(p_filter, 'all')
      when 'unpaid' then b.status = 'open' and b.money_state in ('unpaid', 'partial')
      when 'ship' then b.physical and b.status in ('open', 'fulfilled')
                       and b.money_state in ('paid', 'overpaid') and b.step is distinct from 'handed'
      when 'done' then b.status = 'fulfilled' and (not b.physical or b.step = 'handed')
      when 'closed' then b.status in ('cancelled', 'expired')
      else true end
  ),
  lim as (select least(greatest(coalesce(p_limit, 30), 1), 100) as n),
  page as (
    select * from picked p
    where p_after_at is null
       or (p.created_at, p.id) < (p_after_at, coalesce(p_after_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))
    order by p.created_at desc, p.id desc
    limit (select n + 1 from lim)
  ),
  numbered as (
    select p.*, row_number() over (order by p.created_at desc, p.id desc) as rn from page p
  )
  select jsonb_build_object(
    'total', (select count(*) from picked),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
          'order_id', x.id, 'no', x.no, 'status', x.status, 'created_at', x.created_at,
          'currency', x.currency, 'total_minor', x.total_minor, 'paid_minor', x.paid_minor,
          'due_minor', x.due_minor, 'money_state', x.money_state, 'step', x.step,
          'physical', x.physical,
          'buyer_name', (select b.name from v4.buyers b where b.bot_id = p_bot_id and b.id = x.buyer_id),
          'items', (select coalesce(jsonb_agg(i.title order by i.id), '[]'::jsonb)
                      from v4.order_items i where i.bot_id = p_bot_id and i.order_id = x.id),
          'tracking', (select s.number from v4.shipments s
                        where s.bot_id = p_bot_id and s.order_id = x.id order by s.id desc limit 1))
        order by x.created_at desc, x.id desc)
      from numbered x where x.rn <= (select n from lim)), '[]'::jsonb),
    'next', (
      select jsonb_build_object('at', x.created_at, 'id', x.id)
      from numbered x
      where x.rn = (select n from lim)
        and exists (select 1 from numbered y where y.rn > (select n from lim))))
$$;

revoke all on function v4.orders_page(uuid, text, bigint, timestamptz, uuid, integer)
  from public, anon, authenticated;
grant execute on function v4.orders_page(uuid, text, bigint, timestamptz, uuid, integer)
  to service_role, tenant_bot;

-- Проверка (должна вернуть 1):
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname = 'orders_page';
