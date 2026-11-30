-- Заказы: сохранённые виды и массовое «напомнить об оплате» (план, неделя 4, идеи 4 и 5).
-- 1) orders_page получает «старше N часов» (p_older_hours, до 720) — для видов вроде
--    «не оплатили > 2 ч». Старая сигнатура (045) снимается, вызовы с 6 аргументами
--    (056 claim_morning) идут в новую по умолчаниям.
-- 2) order_views: вид = имя, фильтр и «старше N часов». До 20 на магазин, имя уникально.
-- 3) remind_unpaid: каждому неоплаченному открытому заказу старше N часов — одно
--    напоминание покупателю. «Один раз» — вставка в pay_reminders (ключ — заказ) до
--    уведомления; повторное нажатие и второй сотрудник ничего не шлют. Итог:
--    {queued, already}. Шлёт крон уведомлений (audience buyer, now).
-- Схема только v4.

drop function if exists v4.orders_page(uuid, text, bigint, timestamptz, uuid, integer);
create or replace function v4.orders_page(
  p_bot_id uuid, p_filter text default 'all', p_no bigint default null,
  p_after_at timestamptz default null, p_after_id uuid default null, p_limit integer default 30,
  p_older_hours integer default null, p_now timestamptz default now()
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
      and (p_older_hours is null
           or o.created_at <= p_now - make_interval(hours => least(greatest(p_older_hours, 1), 720)))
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

revoke all on function v4.orders_page(uuid, text, bigint, timestamptz, uuid, integer, integer, timestamptz)
  from public, anon, authenticated;
grant execute on function v4.orders_page(uuid, text, bigint, timestamptz, uuid, integer, integer, timestamptz)
  to service_role, tenant_bot;

create table if not exists v4.order_views (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 40),
  filter text not null check (filter in ('all', 'unpaid', 'ship', 'done', 'closed')),
  older_hours integer check (older_hours between 1 and 720),
  created_by text not null,
  created_at timestamptz not null default now(),
  unique (bot_id, name)
);

alter table v4.order_views enable row level security;
drop policy if exists tenant_isolation on v4.order_views;
create policy tenant_isolation on v4.order_views for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.order_views from public, anon, authenticated, tenant_bot;
grant select, insert, delete on v4.order_views to service_role, tenant_bot;

create or replace function v4.list_order_views(p_bot_id uuid)
returns table (id uuid, name text, filter text, older_hours integer)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select v.id, v.name, v.filter, v.older_hours from v4.order_views v
  where v.bot_id = p_bot_id order by v.created_at, v.id
$$;

-- Сохранить вид: то же имя — заменить фильтр (id прежний); больше 20 — 'full'.
create or replace function v4.save_order_view(
  p_bot_id uuid, p_name text, p_filter text, p_older_hours integer, p_by text
) returns text language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  vid uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('v4.order_views:' || p_bot_id::text, 0));
  select v.id into vid from v4.order_views v where v.bot_id = p_bot_id and v.name = btrim(p_name);
  if vid is not null then
    delete from v4.order_views where id = vid;
    insert into v4.order_views (id, bot_id, name, filter, older_hours, created_by)
    values (vid, p_bot_id, btrim(p_name), p_filter, p_older_hours, p_by);
    return vid::text;
  end if;
  if (select count(*) from v4.order_views v where v.bot_id = p_bot_id) >= 20 then
    return 'full';
  end if;
  insert into v4.order_views (bot_id, name, filter, older_hours, created_by)
  values (p_bot_id, btrim(p_name), p_filter, p_older_hours, p_by)
  returning id into vid;
  return vid::text;
end $$;

create or replace function v4.delete_order_view(p_bot_id uuid, p_id uuid)
returns boolean language sql security invoker set search_path = v4, pg_temp as $$
  with d as (delete from v4.order_views where bot_id = p_bot_id and id = p_id returning 1)
  select exists (select 1 from d)
$$;

create table if not exists v4.pay_reminders (
  bot_id uuid not null,
  order_id uuid not null,
  reminded_by text not null,
  reminded_at timestamptz not null default now(),
  primary key (bot_id, order_id)
);

alter table v4.pay_reminders enable row level security;
drop policy if exists tenant_isolation on v4.pay_reminders;
create policy tenant_isolation on v4.pay_reminders for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.pay_reminders from public, anon, authenticated, tenant_bot;
grant select, insert on v4.pay_reminders to service_role, tenant_bot;

-- Напомнить об оплате всем открытым заказам с долгом старше p_older_hours (1..720),
-- ещё не просроченным. Тестовые заказы тоже (продавец проверяет на себе).
create or replace function v4.remind_unpaid(
  p_bot_id uuid, p_older_hours integer, p_by text, p_now timestamptz default now()
) returns jsonb language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  o record;
  queued integer := 0;
  already integer := 0;
begin
  if coalesce(length(btrim(p_by)), 0) = 0 then
    raise exception using errcode = 'P0001', message = 'v4:reason_required';
  end if;
  for o in
    select x.id, x.no, x.buyer_id, m.due_minor, m.currency
    from v4.orders x
    join v4.order_money m on m.order_id = x.id and m.bot_id = x.bot_id
    where x.bot_id = p_bot_id and x.status = 'open' and x.expires_at > p_now
      and m.money_state in ('unpaid', 'partial') and m.due_minor > 0
      and x.created_at <= p_now - make_interval(hours => least(greatest(coalesce(p_older_hours, 1), 1), 720))
    order by x.created_at, x.id
  loop
    insert into v4.pay_reminders (bot_id, order_id, reminded_by, reminded_at)
    values (p_bot_id, o.id, btrim(p_by), p_now)
    on conflict do nothing;
    if not found then
      already := already + 1;
      continue;
    end if;
    if v4.notify(p_bot_id, 'buyer', 'now', 'pay_remind', 'pay_remind:' || o.id, null, o.id,
         jsonb_build_object('buyer_id', o.buyer_id, 'order_no', o.no,
                            'due_minor', o.due_minor, 'currency', o.currency)) then
      queued := queued + 1;
    else
      already := already + 1;
    end if;
  end loop;
  return jsonb_build_object('queued', queued, 'already', already);
end $$;

revoke all on function v4.list_order_views(uuid),
  v4.save_order_view(uuid, text, text, integer, text), v4.delete_order_view(uuid, uuid),
  v4.remind_unpaid(uuid, integer, text, timestamptz) from public, anon, authenticated;
grant execute on function v4.list_order_views(uuid),
  v4.save_order_view(uuid, text, text, integer, text), v4.delete_order_view(uuid, uuid),
  v4.remind_unpaid(uuid, integer, text, timestamptz) to service_role, tenant_bot;

-- Проверка (должна вернуть 2 и 5):
-- select (select count(*) from information_schema.tables
--          where table_schema = 'v4' and table_name in ('order_views', 'pay_reminders')) as t,
--        (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--          where n.nspname = 'v4' and p.proname in ('orders_page', 'list_order_views',
--            'save_order_view', 'delete_order_view', 'remind_unpaid')) as fns;
