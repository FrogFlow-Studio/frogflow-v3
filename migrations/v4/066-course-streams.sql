-- Потоки курса по расписанию (план, неделя 6, идея 29; как потоки v3,
-- core/courses/cohort.ts). Поток — общая дата старта: все купившие в его набор
-- начинают вместе, урок открывается на свой день от старта (lessons.open_day,
-- 0 или пусто — сразу), опоздавший в набор сразу видит уже открытые. Без потока
-- (или купил после конца всех наборов) — дни считаются от начала доступа, как
-- раньше. Поток доступа считается, а не хранится: первый по старту поток, набор
-- которого (enroll_until, иначе старт) не кончился к покупке.
-- Открылся урок — ученику одно уведомление (ключ notify: доступ + урок), в
-- Instagram/WhatsApp — только в открытом окне ответа. Неоткрытый урок не
-- отмечается пройденным, и «ученик пропал» (063) не торопит к закрытому уроку.
-- Схема только v4.

alter table v4.lessons add column if not exists open_day integer
  check (open_day is null or open_day between 0 and 365);
grant update (open_day) on v4.lessons to service_role, tenant_bot;

create table if not exists v4.course_streams (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null,
  product_id uuid not null,
  title text not null check (char_length(title) between 1 and 80),
  starts_at timestamptz not null,
  enroll_until timestamptz,
  created_by text not null,
  created_at timestamptz not null default now(),
  unique (bot_id, id),
  check (enroll_until is null or enroll_until <= starts_at + interval '365 days'),
  foreign key (bot_id, product_id) references v4.products (bot_id, id) on delete cascade
);
create index if not exists course_streams_product on v4.course_streams (product_id, starts_at);

alter table v4.course_streams enable row level security;
drop policy if exists tenant_isolation on v4.course_streams;
create policy tenant_isolation on v4.course_streams for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.course_streams from public, anon, authenticated, tenant_bot;
grant select, insert, delete on v4.course_streams to service_role, tenant_bot;

-- Начало курса для доступа: старт потока, в набор которого попала покупка, иначе начало доступа.
create or replace function v4.course_start(p_access_id uuid)
returns timestamptz language sql stable security invoker set search_path = v4, pg_temp as $$
  select coalesce(
    (select s.starts_at from v4.course_streams s
      where s.bot_id = a.bot_id and s.product_id = a.product_id
        and coalesce(s.enroll_until, s.starts_at) >= a.created_at
      order by s.starts_at, s.id limit 1),
    a.starts_at)
  from v4.access a where a.id = p_access_id
$$;

-- Уроки ученика: когда открывается, открыт ли, пройден ли. Доступа нет — пусто.
create or replace function v4.student_lessons(
  p_bot_id uuid, p_buyer_id uuid, p_product_id uuid, p_now timestamptz default now()
) returns table (id uuid, title text, "position" integer, opens_at timestamptz, open boolean, done boolean)
language sql stable security invoker set search_path = v4, pg_temp as $$
  with acc as (
    select a.id from v4.access a
    where a.bot_id = p_bot_id and a.buyer_id = p_buyer_id and a.product_id = p_product_id
      and a.status = 'active' and (a.ends_at is null or a.ends_at > p_now)
    order by a.created_at desc, a.id limit 1
  ), st as (select v4.course_start(acc.id) as at from acc)
  select l.id, l.title, l."position",
    st.at + make_interval(days => coalesce(l.open_day, 0)),
    st.at + make_interval(days => coalesce(l.open_day, 0)) <= p_now,
    exists (select 1 from v4.lesson_progress g where g.buyer_id = p_buyer_id and g.lesson_id = l.id)
  from v4.lessons l cross join st
  where l.bot_id = p_bot_id and l.product_id = p_product_id
  order by l."position", l.id
$$;

-- Пройти урок: только открытый (по потоку или началу доступа).
create or replace function v4.complete_lesson(
  p_bot_id uuid, p_buyer_id uuid, p_lesson_id uuid, p_now timestamptz default now()
) returns boolean language plpgsql as $$
declare
  prod uuid;
  aid uuid;
  wrote integer;
begin
  select product_id into prod from v4.lessons where id = p_lesson_id and bot_id = p_bot_id;
  if prod is null then raise exception using errcode = 'P0001', message = 'v4:product_not_found'; end if;
  select a.id into aid from v4.access a
  where a.bot_id = p_bot_id and a.buyer_id = p_buyer_id and a.product_id = prod
    and a.status = 'active' and (a.ends_at is null or a.ends_at > p_now)
  order by a.created_at desc, a.id limit 1;
  if aid is null then
    raise exception using errcode = 'P0001', message = 'v4:no_access';
  end if;
  if v4.course_start(aid) + make_interval(days => coalesce(
       (select open_day from v4.lessons where id = p_lesson_id), 0)) > p_now then
    raise exception using errcode = 'P0001', message = 'v4:lesson_closed';
  end if;
  insert into v4.lesson_progress (bot_id, buyer_id, lesson_id, completed_at)
  values (p_bot_id, p_buyer_id, p_lesson_id, p_now)
  on conflict do nothing;
  get diagnostics wrote = row_count;
  return wrote = 1;
end $$;

-- Уроки магазина для панели: с днём открытия.
drop function if exists v4.list_lessons(uuid);
create or replace function v4.list_lessons(p_bot_id uuid)
returns table (id uuid, product_id uuid, title text, "position" integer, open_day integer)
language sql stable as $$
  select id, product_id, title, "position", open_day
  from v4.lessons
  where bot_id = p_bot_id
  order by product_id, "position", id
$$;

-- День открытия урока (0..365, null — сразу). Итог: ok, no_lesson, bad_day.
create or replace function v4.set_lesson_day(
  p_bot_id uuid, p_lesson_id uuid, p_day integer, p_by text
) returns text language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  if coalesce(length(btrim(p_by)), 0) = 0 then
    raise exception using errcode = 'P0001', message = 'v4:reason_required';
  end if;
  if p_day is not null and (p_day < 0 or p_day > 365) then return 'bad_day'; end if;
  update v4.lessons set open_day = nullif(p_day, 0) where bot_id = p_bot_id and id = p_lesson_id;
  if not found then return 'no_lesson'; end if;
  return 'ok';
end $$;

-- Потоки курса для панели.
create or replace function v4.list_streams(p_bot_id uuid, p_product_id uuid)
returns table (id uuid, title text, starts_at timestamptz, enroll_until timestamptz, students integer)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select s.id, s.title, s.starts_at, s.enroll_until,
    (select count(*)::integer from v4.access a
      where a.bot_id = s.bot_id and a.product_id = s.product_id and a.status = 'active'
        and v4.course_start(a.id) = s.starts_at)
  from v4.course_streams s
  where s.bot_id = p_bot_id and s.product_id = p_product_id
  order by s.starts_at, s.id
$$;

-- Новый поток клуба (курса). Итог: id потока или no_product, bad_dates, too_many (больше 20).
create or replace function v4.add_stream(
  p_bot_id uuid, p_product_id uuid, p_title text, p_starts_at timestamptz,
  p_enroll_until timestamptz, p_by text
) returns text language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  sid uuid;
begin
  if coalesce(length(btrim(p_by)), 0) = 0 then
    raise exception using errcode = 'P0001', message = 'v4:reason_required';
  end if;
  perform 1 from v4.products p
   where p.bot_id = p_bot_id and p.id = p_product_id and p.kind = 'club' and p.status = 'active'
   for update;
  if not found then return 'no_product'; end if;
  if p_starts_at is null or coalesce(length(btrim(p_title)), 0) = 0
     or char_length(btrim(p_title)) > 80
     or (p_enroll_until is not null and p_enroll_until > p_starts_at + interval '365 days') then
    return 'bad_dates';
  end if;
  if (select count(*) from v4.course_streams where bot_id = p_bot_id and product_id = p_product_id) >= 20 then
    return 'too_many';
  end if;
  insert into v4.course_streams (bot_id, product_id, title, starts_at, enroll_until, created_by)
  values (p_bot_id, p_product_id, btrim(p_title), p_starts_at, p_enroll_until, btrim(p_by))
  returning id into sid;
  return sid::text;
end $$;

-- Удалить поток (его ученики переходят в следующий набор или считают от покупки).
create or replace function v4.delete_stream(p_bot_id uuid, p_stream_id uuid)
returns boolean language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  delete from v4.course_streams where bot_id = p_bot_id and id = p_stream_id;
  return found;
end $$;

-- Открывшиеся уроки: ученику одно уведомление на урок. Только уроки, открывшиеся
-- после покупки и не раньше чем за 2 дня (старые не догоняем). До 100 за запуск.
create or replace function v4.notify_opened_lessons(p_bot_id uuid, p_now timestamptz default now())
returns integer language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  s record;
  n integer := 0;
begin
  for s in
    select x.* from (
      select a.id as access_id, a.buyer_id, a.created_at, p.title as course, l.id as lesson_id,
        l.title as lesson,
        v4.course_start(a.id) + make_interval(days => coalesce(l.open_day, 0)) as opens_at,
        v4.buyer_address(p_bot_id, a.buyer_id) as addr
      from v4.access a
      join v4.products p on p.bot_id = a.bot_id and p.id = a.product_id
      join v4.lessons l on l.bot_id = a.bot_id and l.product_id = a.product_id
      left join v4.orders o on o.bot_id = a.bot_id and o.id = a.order_id
      where a.bot_id = p_bot_id and a.status = 'active'
        and (a.ends_at is null or a.ends_at > p_now)
        and not coalesce(o.is_test, false)
    ) x
    where x.opens_at <= p_now and x.opens_at > x.created_at
      and x.opens_at > p_now - interval '2 days'
      and x.addr is not null
      and v4.reply_window_open(p_bot_id, x.addr ->> 'channel', x.addr ->> 'external_id', p_now)
      and not exists (select 1 from v4.notifications k
                       where k.bot_id = p_bot_id
                         and k.dedupe_key = 'lesson_open:' || x.access_id || ':' || x.lesson_id)
    order by x.opens_at, x.access_id, x.lesson_id
    limit 100
  loop
    if v4.notify(p_bot_id, 'buyer', 'now', 'lesson_open',
         'lesson_open:' || s.access_id || ':' || s.lesson_id, null, null,
         jsonb_build_object('buyer_id', s.buyer_id, 'course', s.course, 'lesson', s.lesson)) then
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- «Ученик пропал» (063): не торопить к уроку, который ещё не открылся, и считать
-- перерыв не раньше, чем открылся следующий урок (открылся вчера — ещё не пропал).
create or replace function v4.nudge_idle_students(
  p_bot_id uuid, p_days integer default 5, p_now timestamptz default now()
) returns integer language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  s record;
  n integer := 0;
  d integer := least(greatest(coalesce(p_days, 5), 1), 60);
begin
  for s in
    select x.* from (
      select a.id as access_id, a.buyer_id, a.product_id, p.title as course,
        greatest(
          coalesce((select max(g.completed_at) from v4.lesson_progress g
                      join v4.lessons l on l.id = g.lesson_id
                     where g.buyer_id = a.buyer_id and l.product_id = a.product_id),
                   a.starts_at),
          nx.opens_at) as last_at,
        nx.title as next_lesson,
        v4.buyer_address(p_bot_id, a.buyer_id) as addr,
        (select b.name from v4.buyers b where b.bot_id = p_bot_id and b.id = a.buyer_id) as name
      from v4.access a
      join v4.products p on p.bot_id = a.bot_id and p.id = a.product_id
      left join v4.orders o on o.bot_id = a.bot_id and o.id = a.order_id
      cross join lateral (
        select l.title, v4.course_start(a.id) + make_interval(days => coalesce(l.open_day, 0)) as opens_at
        from v4.lessons l
        where l.product_id = a.product_id
          and not exists (select 1 from v4.lesson_progress g
                           where g.buyer_id = a.buyer_id and g.lesson_id = l.id)
        order by l.position limit 1
      ) nx
      where a.bot_id = p_bot_id and a.status = 'active' and a.starts_at <= p_now
        and not coalesce(o.is_test, false)
    ) x
    where x.last_at <= p_now - make_interval(days => d)
      and x.addr is not null
      and v4.reply_window_open(p_bot_id, x.addr ->> 'channel', x.addr ->> 'external_id', p_now)
      and not exists (select 1 from v4.student_nudges k
                       where k.access_id = x.access_id and k.last_activity_at = x.last_at)
    order by x.last_at, x.access_id
    limit 50
  loop
    insert into v4.student_nudges (bot_id, access_id, last_activity_at, nudged_at)
    values (p_bot_id, s.access_id, s.last_at, p_now)
    on conflict do nothing;
    continue when not found;
    if v4.notify(p_bot_id, 'buyer', 'now', 'student_idle',
         'student_idle:buyer:' || s.access_id || ':' || extract(epoch from s.last_at)::bigint, null, null,
         jsonb_build_object('buyer_id', s.buyer_id, 'course', s.course, 'lesson', s.next_lesson)) then
      n := n + 1;
    end if;
    perform v4.notify(p_bot_id, 'seller', 'digest', 'student_idle',
         'student_idle:seller:' || s.access_id || ':' || extract(epoch from s.last_at)::bigint, null, null,
         jsonb_build_object('name', coalesce(s.name, ''), 'course', s.course, 'days', d));
  end loop;
  return n;
end $$;

revoke all on function v4.course_start(uuid), v4.student_lessons(uuid, uuid, uuid, timestamptz),
  v4.list_lessons(uuid), v4.set_lesson_day(uuid, uuid, integer, text),
  v4.list_streams(uuid, uuid), v4.add_stream(uuid, uuid, text, timestamptz, timestamptz, text),
  v4.delete_stream(uuid, uuid)
  from public, anon, authenticated;
grant execute on function v4.course_start(uuid), v4.student_lessons(uuid, uuid, uuid, timestamptz),
  v4.list_lessons(uuid), v4.set_lesson_day(uuid, uuid, integer, text),
  v4.list_streams(uuid, uuid), v4.add_stream(uuid, uuid, text, timestamptz, timestamptz, text),
  v4.delete_stream(uuid, uuid)
  to service_role, tenant_bot;
revoke all on function v4.notify_opened_lessons(uuid, timestamptz)
  from public, anon, authenticated, tenant_bot;
grant execute on function v4.notify_opened_lessons(uuid, timestamptz) to service_role;

-- Проверка (должна вернуть 1, 1 и 8):
-- select (select count(*) from information_schema.columns
--          where table_schema = 'v4' and table_name = 'lessons' and column_name = 'open_day') as col,
--        (select count(*) from information_schema.tables
--          where table_schema = 'v4' and table_name = 'course_streams') as t,
--        (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--          where n.nspname = 'v4' and p.proname in ('course_start', 'student_lessons', 'set_lesson_day',
--            'list_streams', 'add_stream', 'delete_stream', 'notify_opened_lessons', 'list_lessons')) as fns;
