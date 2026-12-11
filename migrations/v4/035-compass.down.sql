-- Откат v4/035. Только схема v4.

revoke delete on v4.quiz_attempts from tenant_bot;
drop function if exists v4.money_by_currency(uuid);
drop function if exists v4.product_photos(uuid);
drop function if exists v4.submit_receipt_file(uuid, uuid, text, text, text, text, text);
drop function if exists v4.lesson_reached(uuid, uuid);
drop function if exists v4.buyer_language(uuid, text, text);
drop trigger if exists products_mark_physical on v4.products;
drop function if exists v4.product_mark_physical();
alter table v4.receipts drop column if exists body;
alter table v4.products drop column if exists physical;

-- Функции, которые 035 переписал, — к виду до 035 (разбор 06.12, 3.10: откат возвращал их тело из 035).
-- из 033-school-stock.sql
create or replace function v4.extend_access(
  p_bot_id uuid, p_access_id uuid, p_ends_at timestamptz, p_by text
) returns uuid language plpgsql as $$
declare
  a v4.access;
  nid uuid;
begin
  select * into a from v4.access where id = p_access_id and bot_id = p_bot_id;
  if not found then raise exception using errcode = 'P0001', message = 'v4:access_not_found'; end if;
  if a.ends_at is null or p_ends_at is null or p_ends_at <= a.ends_at then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  insert into v4.access (
    bot_id, buyer_id, product_id, kind, status, source, starts_at, ends_at, created_by)
  values (
    a.bot_id, a.buyer_id, a.product_id, a.kind, 'active', 'manual', a.ends_at, p_ends_at, p_by)
  returning id into nid;
  insert into v4.access_events (bot_id, access_id, kind, ends_at, created_by)
  values (p_bot_id, nid, 'extended', p_ends_at, p_by);
  return nid;
end $$;
-- из 033-school-stock.sql
create or replace function v4.notify_waitlist(p_bot_id uuid, p_product_id uuid)
returns integer language plpgsql as $$
declare
  w record;
  title text;
  n integer := 0;
begin
  select p.title into title from v4.products p where p.id = p_product_id and p.bot_id = p_bot_id;
  for w in
    select buyer_id from v4.waitlist
    where bot_id = p_bot_id and product_id = p_product_id
    order by buyer_id
  loop
    if v4.notify(p_bot_id, 'buyer', 'now', 'waitlist_back',
                 'waitlist_back:' || p_product_id::text || ':' || w.buyer_id::text,
                 null, null,
                 jsonb_build_object('buyer_id', w.buyer_id, 'product_id', p_product_id, 'title', title))
    then
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
-- из 034-operator-desk.sql
create or replace function v4.operator_desk(p_now timestamptz default now())
returns jsonb language sql stable as $$
  select jsonb_build_object(
    'unbooked', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', c.id, 'bot_id', c.bot_id, 'order_id', c.order_id, 'order_no', o.no)
        order by c.created_at, c.id)
      from v4.cases c
      left join v4.orders o on o.bot_id = c.bot_id and o.id = c.order_id
      where c.status = 'open' and c.kind = 'payment_on_closed'), '[]'::jsonb),
    'silence', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'bot_id', c.bot_id, 'buyer_id', c.buyer_id)
        order by c.created_at, c.id)
      from v4.cases c
      where c.status = 'open' and c.kind = 'handoff' and c.dedupe_key like 'unanswered:%'
        and c.created_at <= p_now), '[]'::jsonb),
    'wallet_empty', coalesce((
      select jsonb_agg(jsonb_build_object('bot_id', w.bot_id, 'balance_micro_usd', w.balance_micro_usd)
        order by w.bot_id)
      from v4.ai_wallet w
      where w.balance_micro_usd = 0), '[]'::jsonb),
    'channel', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'bot_id', c.bot_id)
        order by c.created_at, c.id)
      from v4.cases c
      where c.status = 'open' and c.kind = 'channel_down'), '[]'::jsonb),
    'preflight', coalesce((
      select jsonb_agg(jsonb_build_object(
          'bot_id', s.bot_id, 'blockers', v4.shop_preflight(s.bot_id)->'blockers')
        order by s.bot_id)
      from v4.shops s
      where jsonb_array_length(coalesce(v4.shop_preflight(s.bot_id)->'blockers', '[]'::jsonb)) > 0
    ), '[]'::jsonb),
    'delivery', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'bot_id', c.bot_id, 'order_no', o.no)
        order by c.created_at, c.id)
      from v4.cases c
      left join v4.orders o on o.bot_id = c.bot_id and o.id = c.order_id
      where c.status = 'open' and c.kind = 'delivery_failed'), '[]'::jsonb),
    'billing_minor', coalesce((
      select sum(l.amount_minor) from v4.ledger l where l.book = 'billing' and l.kind = 'payment'), 0),
    'sales_minor', coalesce((
      select sum(l.amount_minor) from v4.ledger l where l.book = 'sales' and l.kind = 'payment'), 0),
    'confirmed_invoices', (select count(*) from v4.invoices where status = 'confirmed'),
    'unpaid_invoices', (
      select count(*) from v4.invoices i
      where i.status = 'confirmed'
        and not exists (
          select 1 from v4.ledger l
          where l.invoice_id = i.id and l.book = 'billing' and l.kind = 'payment')))
$$;
-- из 033-school-stock.sql
create or replace function v4.order_item_same_shelf() returns trigger
language plpgsql as $$
begin
  if exists (
    select 1
    from v4.order_items oi
    join v4.products other on other.id = oi.product_id and other.bot_id = oi.bot_id
    join v4.products mine on mine.id = new.product_id and mine.bot_id = new.bot_id
    where oi.order_id = new.order_id
      and oi.id is distinct from new.id
      and other.track_stock is distinct from mine.track_stock
  ) then
    raise exception using errcode = 'P0001', message = 'v4:mixed_cart';
  end if;
  return new;
end $$;
-- из 033-school-stock.sql
create or replace function v4.pause_quiz(
  p_bot_id uuid, p_buyer_id uuid, p_lesson_id uuid, p_by text
) returns boolean language plpgsql as $$
declare
  n integer;
begin
  if p_by is null or p_by not like 'seller:%' then
    raise exception using errcode = 'P0001', message = 'v4:not_seller';
  end if;
  if not exists (select 1 from v4.lessons where id = p_lesson_id and bot_id = p_bot_id) then
    raise exception using errcode = 'P0001', message = 'v4:product_not_found';
  end if;
  select coalesce(max(q.n), 0) + 1 into n
  from v4.quiz_attempts q
  where q.buyer_id = p_buyer_id and q.lesson_id = p_lesson_id;
  insert into v4.quiz_attempts (bot_id, buyer_id, lesson_id, n, passed, paused, created_by)
  values (p_bot_id, p_buyer_id, p_lesson_id, n, false, true, p_by);
  return true;
end $$;
-- из 033-school-stock.sql
create or replace function v4.reset_quiz(
  p_bot_id uuid, p_buyer_id uuid, p_lesson_id uuid, p_by text
) returns boolean language plpgsql as $$
begin
  if p_by is null or p_by not like 'seller:%' then
    raise exception using errcode = 'P0001', message = 'v4:not_seller';
  end if;
  update v4.quiz_attempts set paused = false
  where bot_id = p_bot_id and buyer_id = p_buyer_id and lesson_id = p_lesson_id and paused;
  return true;
end $$;
-- из 033-school-stock.sql
create or replace function v4.set_fulfillment(
  p_bot_id uuid, p_order_id uuid, p_on date, p_zone text, p_address text, p_flower jsonb default null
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
    where oi.order_id = p_order_id and oi.bot_id = p_bot_id and p.track_stock;
    earliest := ((now() at time zone coalesce(tz, 'Asia/Almaty'))::date + coalesce(lead, 0));
    if p_on < earliest then
      raise exception using errcode = 'P0001', message = 'v4:date_early';
    end if;
  end if;
  update v4.orders set
    fulfill_on = p_on,
    fulfill_zone = p_zone,
    fulfill_address = p_address,
    flower = p_flower
  where id = p_order_id and bot_id = p_bot_id;
  return found;
end $$;
-- из 033-school-stock.sql
create or replace function v4.submit_homework(
  p_bot_id uuid, p_buyer_id uuid, p_lesson_id uuid, p_body text, p_by text
) returns uuid language plpgsql as $$
declare
  prod uuid;
  nxt uuid;
begin
  if coalesce(p_body, '') = '' then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  select product_id into prod from v4.lessons where id = p_lesson_id and bot_id = p_bot_id;
  if prod is null then raise exception using errcode = 'P0001', message = 'v4:product_not_found'; end if;
  if not exists (
    select 1 from v4.access a
    where a.bot_id = p_bot_id and a.buyer_id = p_buyer_id and a.product_id = prod
      and a.status = 'active' and (a.ends_at is null or a.ends_at > now())
  ) then
    raise exception using errcode = 'P0001', message = 'v4:no_access';
  end if;
  insert into v4.homework (bot_id, buyer_id, lesson_id, body)
  values (p_bot_id, p_buyer_id, p_lesson_id, p_body)
  on conflict (buyer_id, lesson_id) do nothing;
  insert into v4.lesson_progress (bot_id, buyer_id, lesson_id)
  values (p_bot_id, p_buyer_id, p_lesson_id)
  on conflict do nothing;
  nxt := v4.next_lesson(p_lesson_id);
  return nxt;
end $$;
-- из 033-school-stock.sql
create or replace function v4.submit_quiz(
  p_bot_id uuid, p_buyer_id uuid, p_lesson_id uuid, p_passed boolean, p_by text
) returns uuid language plpgsql as $$
declare
  prod uuid;
  n integer;
begin
  select product_id into prod from v4.lessons where id = p_lesson_id and bot_id = p_bot_id;
  if prod is null then raise exception using errcode = 'P0001', message = 'v4:product_not_found'; end if;
  if not exists (
    select 1 from v4.access a
    where a.bot_id = p_bot_id and a.buyer_id = p_buyer_id and a.product_id = prod
      and a.status = 'active' and (a.ends_at is null or a.ends_at > now())
  ) then
    raise exception using errcode = 'P0001', message = 'v4:no_access';
  end if;
  if exists (
    select 1 from v4.quiz_attempts q
    where q.buyer_id = p_buyer_id and q.lesson_id = p_lesson_id and q.paused
  ) then
    raise exception using errcode = 'P0001', message = 'v4:quiz_paused';
  end if;
  select coalesce(max(q.n), 0) + 1 into n
  from v4.quiz_attempts q
  where q.buyer_id = p_buyer_id and q.lesson_id = p_lesson_id;
  insert into v4.quiz_attempts (bot_id, buyer_id, lesson_id, n, passed, paused, created_by)
  values (p_bot_id, p_buyer_id, p_lesson_id, n, coalesce(p_passed, false), false, p_by);
  if p_passed then
    insert into v4.lesson_progress (bot_id, buyer_id, lesson_id)
    values (p_bot_id, p_buyer_id, p_lesson_id)
    on conflict do nothing;
    return v4.next_lesson(p_lesson_id);
  end if;
  return null;
end $$;
