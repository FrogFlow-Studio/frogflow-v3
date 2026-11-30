drop function if exists v4.notify_opened_lessons(uuid, timestamptz);
drop function if exists v4.delete_stream(uuid, uuid);
drop function if exists v4.add_stream(uuid, uuid, text, timestamptz, timestamptz, text);
drop function if exists v4.list_streams(uuid, uuid);
drop function if exists v4.set_lesson_day(uuid, uuid, integer, text);
drop function if exists v4.student_lessons(uuid, uuid, uuid, timestamptz);

-- Прежние complete_lesson (024) и nudge_idle_students (063) — без дней открытия.
create or replace function v4.complete_lesson(
  p_bot_id uuid, p_buyer_id uuid, p_lesson_id uuid, p_now timestamptz default now()
) returns boolean language plpgsql as $$
declare
  prod uuid;
  wrote integer;
begin
  select product_id into prod from v4.lessons where id = p_lesson_id and bot_id = p_bot_id;
  if prod is null then raise exception using errcode = 'P0001', message = 'v4:product_not_found'; end if;
  if not exists (
    select 1 from v4.access a
    where a.bot_id = p_bot_id and a.buyer_id = p_buyer_id and a.product_id = prod
      and a.status = 'active' and (a.ends_at is null or a.ends_at > p_now)
  ) then
    raise exception using errcode = 'P0001', message = 'v4:no_access';
  end if;
  insert into v4.lesson_progress (bot_id, buyer_id, lesson_id, completed_at)
  values (p_bot_id, p_buyer_id, p_lesson_id, p_now)
  on conflict do nothing;
  get diagnostics wrote = row_count;
  return wrote = 1;
end $$;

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
        coalesce((select max(g.completed_at) from v4.lesson_progress g
                    join v4.lessons l on l.id = g.lesson_id
                   where g.buyer_id = a.buyer_id and l.product_id = a.product_id),
                 a.starts_at) as last_at,
        (select l.title from v4.lessons l
          where l.product_id = a.product_id
            and not exists (select 1 from v4.lesson_progress g
                             where g.buyer_id = a.buyer_id and g.lesson_id = l.id)
          order by l.position limit 1) as next_lesson,
        v4.buyer_address(p_bot_id, a.buyer_id) as addr,
        (select b.name from v4.buyers b where b.bot_id = p_bot_id and b.id = a.buyer_id) as name
      from v4.access a
      join v4.products p on p.bot_id = a.bot_id and p.id = a.product_id
      left join v4.orders o on o.bot_id = a.bot_id and o.id = a.order_id
      where a.bot_id = p_bot_id and a.status = 'active' and a.starts_at <= p_now
        and not coalesce(o.is_test, false)
        and exists (select 1 from v4.lessons l where l.product_id = a.product_id)
    ) x
    where x.next_lesson is not null
      and x.last_at <= p_now - make_interval(days => d)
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

drop function if exists v4.course_start(uuid);
drop table if exists v4.course_streams;

drop function if exists v4.list_lessons(uuid);
create or replace function v4.list_lessons(p_bot_id uuid)
returns table (id uuid, product_id uuid, title text, "position" integer)
language sql stable as $$
  select id, product_id, title, "position"
  from v4.lessons
  where bot_id = p_bot_id
  order by product_id, "position", id
$$;
revoke all on function v4.list_lessons(uuid) from public, anon, authenticated;
grant execute on function v4.list_lessons(uuid) to service_role, tenant_bot;

alter table v4.lessons drop column if exists open_day;
