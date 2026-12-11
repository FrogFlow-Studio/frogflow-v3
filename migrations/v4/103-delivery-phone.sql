-- v4/103: телефон для доставки и куда везти — продавцу (разбор 11.5).
-- 1. Оформление в чате не спрашивало телефон: доставка упиралась в продавца,
--    а адрес он нигде не видел. Теперь у заказа fulfill_phone, set_fulfillment
--    принимает p_phone, а «Заказы (v4)» показывают дату, зону, адрес, телефон,
--    время и пожелание (orders_page.delivery).
-- 2. Пожелание к букету — отдельный шаг (flower.note), а не копия адреса.
-- 3. forget_buyer стирает и телефон, и пожелание.
-- Схема только v4.

alter table v4.orders add column if not exists fulfill_phone text
  check (fulfill_phone is null or length(fulfill_phone) between 5 and 20);
grant update (fulfill_phone) on v4.orders to tenant_bot;

drop function if exists v4.set_fulfillment(uuid, uuid, date, text, text, jsonb);
create or replace function v4.set_fulfillment(
  p_bot_id uuid, p_order_id uuid, p_on date, p_zone text, p_address text, p_flower jsonb default null,
  p_phone text default null
) returns boolean language plpgsql as $$
declare
  tz text;
  lead integer;
  earliest date;
begin
  if p_on is not null then
    select s.timezone into tz from v4.shops s where s.bot_id = p_bot_id;
    select coalesce(max(p.lead_days), 0) into lead
    from v4.order_items oi
    join v4.products p on p.id = oi.product_id and p.bot_id = oi.bot_id
    where oi.order_id = p_order_id and oi.bot_id = p_bot_id and p.physical;
    earliest := ((now() at time zone coalesce(tz, 'Asia/Almaty'))::date + coalesce(lead, 0));
    if p_on < earliest then
      raise exception using errcode = 'P0001', message = 'v4:date_early';
    end if;
  end if;
  update v4.orders set
    fulfill_on = p_on,
    fulfill_zone = p_zone,
    fulfill_address = p_address,
    flower = p_flower,
    fulfill_phone = nullif(btrim(coalesce(p_phone, '')), '')
  where id = p_order_id and bot_id = p_bot_id;
  return found;
end $$;
revoke all on function v4.set_fulfillment(uuid, uuid, date, text, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function v4.set_fulfillment(uuid, uuid, date, text, text, jsonb, text)
  to service_role, tenant_bot;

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
                        where s.bot_id = p_bot_id and s.order_id = x.id order by s.id desc limit 1),
          -- Куда и когда везти (103): дата, зона, адрес, телефон, время и пожелание.
          'delivery', (select case when o.fulfill_on is null and o.fulfill_address is null then null
                         else jsonb_build_object('on', o.fulfill_on, 'zone', o.fulfill_zone,
                           'address', o.fulfill_address, 'phone', o.fulfill_phone,
                           'slot', o.flower->>'slot', 'note', o.flower->>'note') end
                       from v4.orders o where o.bot_id = p_bot_id and o.id = x.id))
        order by x.created_at desc, x.id desc)
      from numbered x where x.rn <= (select n from lim)), '[]'::jsonb),
    'next', (
      select jsonb_build_object('at', x.created_at, 'id', x.id)
      from numbered x
      where x.rn = (select n from lim)
        and exists (select 1 from numbered y where y.rn > (select n from lim))))
$$;

create or replace function v4.forget_buyer(
  p_bot_id uuid, p_buyer_id uuid, p_by text, p_now timestamptz default now()
) returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  -- Ключи jsonb, где лежат слова покупателя (пересказ передачи, причина, текст).
  pii text[] := array['reason', 'summary', 'text', 'comment', 'note', 'name', 'phone', 'email', 'question'];
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  -- Адрес открытого заказа нужен для выдачи: сначала закрыть заказ, потом обезличить.
  if exists (select 1 from v4.orders
             where bot_id = p_bot_id and buyer_id = p_buyer_id and status = 'open') then
    raise exception using errcode = 'P0001', message = 'v4:buyer_has_open_orders';
  end if;
  update v4.buyers set name = null, email = null, forgotten_at = coalesce(forgotten_at, p_now)
  where bot_id = p_bot_id and id = p_buyer_id;
  if not found then return false; end if;
  -- Адрес доставки (029) лежит в заказе; суммы, номера и статусы остаются.
  update v4.orders set fulfill_address = null, fulfill_phone = null,
                       flower = case when flower ? 'note' then flower - 'note' else flower end
  where bot_id = p_bot_id and buyer_id = p_buyer_id
    and (fulfill_address is not null or fulfill_phone is not null or flower ? 'note');
  update v4.messages set text = ''
  where bot_id = p_bot_id and buyer_id = p_buyer_id and text <> '';
  update v4.comments set text = ''
  where bot_id = p_bot_id and buyer_id = p_buyer_id and text <> '';
  delete from v4.buyer_facts where bot_id = p_bot_id and buyer_id = p_buyer_id;
  -- Слова покупателя в делах, их событиях и уведомлениях; суммы и номера остаются.
  update v4.cases set detail = (detail - pii) || jsonb_build_object('forgotten', true)
  where bot_id = p_bot_id and buyer_id = p_buyer_id and detail ?| pii;
  update v4.case_events e set detail = e.detail - pii
  from v4.cases c
  where c.bot_id = p_bot_id and c.buyer_id = p_buyer_id and e.bot_id = c.bot_id and e.case_id = c.id
    and e.detail ?| pii;
  update v4.notifications n set params = n.params - pii
  from v4.cases c
  where c.bot_id = p_bot_id and c.buyer_id = p_buyer_id and n.bot_id = c.bot_id and n.case_id = c.id
    and n.params ?| pii;
  -- Вопрос покупателя в знаниях и кандидатах в экзамен; ответ продавца остаётся.
  update v4.knowledge k set question = '[обезличено]'
  from v4.cases c
  where c.bot_id = p_bot_id and c.buyer_id = p_buyer_id and k.bot_id = c.bot_id and k.case_id = c.id;
  update v4.exam_candidates set question = '[обезличено]', answer = '[обезличено]'
  where bot_id = p_bot_id and buyer_id = p_buyer_id;
  insert into v4.case_events (bot_id, case_id, kind, detail, created_by)
  select p_bot_id, c.id, 'comment', jsonb_build_object('note', 'Покупатель обезличен по просьбе'), p_by
  from v4.cases c where c.bot_id = p_bot_id and c.buyer_id = p_buyer_id and c.status = 'open';
  return true;
end $$;

select v4.bump_schema(103);

-- Проверка (должно вернуть 103 и 1):
-- select v4.schema_version();
-- select count(*) from information_schema.columns
--   where table_schema = 'v4' and table_name = 'orders' and column_name = 'fulfill_phone';
