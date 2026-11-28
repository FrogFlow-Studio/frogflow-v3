-- Школа и склад. Срок изготовления, себестоимость, домашка, тест, сертификат,
-- продление отдельной строкой, лист ожидания одной карточкой.
-- Схема только v4. public не трогаем. Файлы 001–032 не меняем.

alter table v4.products
  add column lead_days integer not null default 0 check (lead_days >= 0),
  add column cost_minor bigint not null default 0 check (cost_minor >= 0),
  add column low_at integer not null default 1 check (low_at >= 0);

-- Цифровой и физический товар в одной корзине не собираются.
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

create trigger order_items_same_shelf
  after insert on v4.order_items
  for each row execute function v4.order_item_same_shelf();

-- Дата не раньше срока изготовления. Цветы остаются jsonb, как их прислали.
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

-- «Заканчивается» — дело, пока остаток ещё больше нуля и не выше порога.
-- Поступление с нуля будит лист ожидания одним уведомлением на покупателя.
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

create or replace function v4.move_stock(
  p_bot_id uuid, p_product_id uuid, p_delta integer, p_reason text,
  p_external_ref text, p_created_by text
) returns integer language plpgsql as $$
declare
  on_hand integer;
  wrote integer;
  left_n integer;
  low integer;
begin
  perform 1 from v4.products where id = p_product_id and bot_id = p_bot_id for update;
  if not found then raise exception using errcode = 'P0001', message = 'v4:product_not_found'; end if;
  if p_reason not in ('receipt', 'sale', 'writeoff', 'stocktake', 'return')
     or p_delta is null or p_delta = 0 then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  on_hand := v4.stock_on_hand(p_bot_id, p_product_id);
  if on_hand + p_delta < 0 then
    raise exception using errcode = 'P0001', message = 'v4:stock_negative';
  end if;
  insert into v4.stock_moves (bot_id, product_id, delta, reason, external_ref, created_by)
  values (p_bot_id, p_product_id, p_delta, p_reason, p_external_ref, p_created_by)
  on conflict (bot_id, external_ref) do nothing;
  get diagnostics wrote = row_count;
  left_n := on_hand + p_delta;
  if wrote = 1 and left_n = 0 then
    perform v4.open_case(p_bot_id, 'stock_low', 'product:' || p_product_id::text, p_created_by, null, null,
      jsonb_build_object('product_id', p_product_id, 'left', 0));
  elsif wrote = 1 and p_delta < 0 and left_n > 0 then
    select low_at into low from v4.products where id = p_product_id and bot_id = p_bot_id;
    if left_n <= coalesce(low, 1) then
      perform v4.open_case(p_bot_id, 'stock_low', 'product:' || p_product_id::text || ':low', p_created_by,
        null, null, jsonb_build_object('product_id', p_product_id, 'left', left_n));
    end if;
  end if;
  if wrote = 1 and on_hand = 0 and left_n > 0 then
    perform v4.notify_waitlist(p_bot_id, p_product_id);
  end if;
  return v4.stock_on_hand(p_bot_id, p_product_id);
end $$;

create or replace function v4.ping_waitlist(p_bot_id uuid)
returns integer language plpgsql as $$
declare
  pid uuid;
  n integer := 0;
begin
  for pid in
    select distinct w.product_id
    from v4.waitlist w
    where w.bot_id = p_bot_id and v4.stock_on_hand(w.bot_id, w.product_id) > 0
    order by w.product_id
  loop
    n := n + v4.notify_waitlist(p_bot_id, pid);
  end loop;
  return n;
end $$;

create or replace function v4.stale_stock(p_bot_id uuid, p_before timestamptz)
returns table (product_id uuid, title text, on_hand integer)
language sql stable as $$
  select p.id, p.title, v4.stock_on_hand(p.bot_id, p.id)
  from v4.products p
  where p.bot_id = p_bot_id
    and p.track_stock
    and v4.stock_on_hand(p.bot_id, p.id) > 0
    and not exists (
      select 1 from v4.stock_moves m
      where m.bot_id = p.bot_id and m.product_id = p.id and m.created_at >= p_before)
  order by p.title, p.id
$$;

-- ── школа ────────────────────────────────────────────────────────────────────
create table v4.homework (
  id bigint generated always as identity primary key,
  bot_id uuid not null,
  buyer_id uuid not null,
  lesson_id uuid not null references v4.lessons (id),
  body text not null check (body <> ''),
  submitted_at timestamptz not null default now(),
  unique (buyer_id, lesson_id),
  foreign key (bot_id, buyer_id) references v4.buyers (bot_id, id)
);

create table v4.quiz_attempts (
  id bigint generated always as identity primary key,
  bot_id uuid not null,
  buyer_id uuid not null,
  lesson_id uuid not null references v4.lessons (id),
  n integer not null check (n > 0),
  passed boolean not null,
  paused boolean not null default false,
  created_by text not null,
  created_at timestamptz not null default now(),
  unique (buyer_id, lesson_id, n),
  foreign key (bot_id, buyer_id) references v4.buyers (bot_id, id)
);

create table v4.certificates (
  bot_id uuid not null,
  buyer_id uuid not null,
  product_id uuid not null,
  holder text not null check (holder <> ''),
  issued_at timestamptz not null default now(),
  primary key (buyer_id, product_id),
  foreign key (bot_id, buyer_id) references v4.buyers (bot_id, id),
  foreign key (bot_id, product_id) references v4.products (bot_id, id)
);

create table v4.access_events (
  id bigint generated always as identity primary key,
  bot_id uuid not null,
  access_id uuid not null,
  kind text not null check (kind = 'extended'),
  ends_at timestamptz not null,
  created_by text not null,
  created_at timestamptz not null default now(),
  foreign key (bot_id, access_id) references v4.access (bot_id, id)
);

create or replace function v4.next_lesson(p_lesson_id uuid)
returns uuid language sql stable as $$
  select n.id
  from v4.lessons cur
  join v4.lessons n on n.product_id = cur.product_id and n.position > cur.position
  where cur.id = p_lesson_id
  order by n.position, n.id
  limit 1
$$;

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

create or replace function v4.issue_certificate(
  p_bot_id uuid, p_buyer_id uuid, p_product_id uuid, p_holder text
) returns text language plpgsql as $$
begin
  if coalesce(p_holder, '') = '' then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  if not exists (select 1 from v4.lessons where product_id = p_product_id and bot_id = p_bot_id) then
    raise exception using errcode = 'P0001', message = 'v4:product_not_found';
  end if;
  if exists (
    select 1 from v4.lessons l
    where l.product_id = p_product_id and l.bot_id = p_bot_id
      and not exists (
        select 1 from v4.lesson_progress g
        where g.lesson_id = l.id and g.buyer_id = p_buyer_id)
  ) then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  insert into v4.certificates (bot_id, buyer_id, product_id, holder)
  values (p_bot_id, p_buyer_id, p_product_id, p_holder)
  on conflict (buyer_id, product_id) do nothing;
  return p_holder;
end $$;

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

create or replace function v4.student_card(p_bot_id uuid, p_buyer_id uuid)
returns jsonb language sql stable as $$
  select jsonb_build_object(
    'name', b.name,
    'language', b.language,
    'lessons', (
      select count(*) from v4.lesson_progress g
      where g.bot_id = b.bot_id and g.buyer_id = b.id),
    'ends_at', (
      select max(a.ends_at) from v4.access a
      where a.bot_id = b.bot_id and a.buyer_id = b.id and a.status = 'active'),
    'certificate', (
      select c.holder from v4.certificates c
      where c.bot_id = b.bot_id and c.buyer_id = b.id
      order by c.issued_at desc, c.product_id
      limit 1))
  from v4.buyers b
  where b.bot_id = p_bot_id and b.id = p_buyer_id
$$;

alter table v4.homework enable row level security;
alter table v4.quiz_attempts enable row level security;
alter table v4.certificates enable row level security;
alter table v4.access_events enable row level security;

create policy tenant_isolation on v4.homework for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
create policy tenant_isolation on v4.quiz_attempts for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
create policy tenant_isolation on v4.certificates for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
create policy tenant_isolation on v4.access_events for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());

revoke all on v4.homework, v4.quiz_attempts, v4.certificates, v4.access_events
  from public, anon, authenticated, tenant_bot;
grant select, insert, update on v4.homework, v4.quiz_attempts, v4.certificates, v4.access_events
  to service_role, tenant_bot;

revoke all on function
  v4.order_item_same_shelf(),
  v4.notify_waitlist(uuid, uuid),
  v4.ping_waitlist(uuid),
  v4.stale_stock(uuid, timestamptz),
  v4.next_lesson(uuid),
  v4.submit_homework(uuid, uuid, uuid, text, text),
  v4.submit_quiz(uuid, uuid, uuid, boolean, text),
  v4.pause_quiz(uuid, uuid, uuid, text),
  v4.reset_quiz(uuid, uuid, uuid, text),
  v4.issue_certificate(uuid, uuid, uuid, text),
  v4.extend_access(uuid, uuid, timestamptz, text),
  v4.student_card(uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  v4.order_item_same_shelf(),
  v4.notify_waitlist(uuid, uuid),
  v4.ping_waitlist(uuid),
  v4.stale_stock(uuid, timestamptz),
  v4.next_lesson(uuid),
  v4.submit_homework(uuid, uuid, uuid, text, text),
  v4.submit_quiz(uuid, uuid, uuid, boolean, text),
  v4.pause_quiz(uuid, uuid, uuid, text),
  v4.reset_quiz(uuid, uuid, uuid, text),
  v4.issue_certificate(uuid, uuid, uuid, text),
  v4.extend_access(uuid, uuid, timestamptz, text),
  v4.student_card(uuid, uuid)
  to service_role, tenant_bot;

-- Проверка (должна вернуть четыре таблицы):
-- select count(*) from information_schema.tables
--  where table_schema = 'v4'
--    and table_name in ('homework', 'quiz_attempts', 'certificates', 'access_events');
