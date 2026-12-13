-- Откат 156: тест к уроку (вопросы урока, сдача в чате, перенос тестов из v3).
drop function if exists v4.carry_lesson_quizzes(uuid, uuid, jsonb);
drop function if exists v4.submit_lesson_quiz(uuid, uuid, uuid, integer, integer, integer, text, timestamptz);
drop function if exists v4.buyer_lesson_quiz(uuid, uuid, uuid, timestamptz);
drop function if exists v4.lesson_quiz_state(uuid, uuid, jsonb, timestamptz);
drop function if exists v4.set_lesson_quiz(uuid, uuid, jsonb, text);

-- «Пройдено» — как в 069.
create or replace function v4.buyer_complete_lesson(
  p_bot_id uuid, p_buyer_id uuid, p_lesson_id uuid, p_now timestamptz default now()
) returns text language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  wrote boolean;
begin
  begin
    wrote := v4.complete_lesson(p_bot_id, p_buyer_id, p_lesson_id, p_now);
  exception when sqlstate 'P0001' then
    if sqlerrm = 'v4:lesson_closed' then return 'closed'; end if;
    return 'no_access';
  end;
  return case when wrote then 'ok' else 'already' end;
end $$;

-- Уроки ученика и кабинета — как в 117, уроки панели — как в 067 (без признака теста).
drop function if exists v4.buyer_lessons(uuid, uuid, timestamptz);
create function v4.buyer_lessons(
  p_bot_id uuid, p_buyer_id uuid, p_now timestamptz default now()
) returns table (course text, lesson_id uuid, title text, "position" integer,
                 opens_at timestamptz, open boolean, done boolean, body text, link text)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select x.course, x.lesson_id, x.title, x."position", x.opens_at, x.opens_at <= p_now, x.done,
    case when x.opens_at <= p_now then x.body end,
    case when x.opens_at <= p_now then x.link end
  from (
    select distinct on (l.id)
      p.title as course, a.created_at, a.product_id, l.id as lesson_id, l.title, l."position",
      l.body, l.link,
      v4.course_start(a.id) + make_interval(days => coalesce(l.open_day, 0)) as opens_at,
      exists (select 1 from v4.lesson_progress g
              where g.bot_id = p_bot_id and g.buyer_id = p_buyer_id and g.lesson_id = l.id) as done
    from v4.access a
    join v4.products p on p.id = a.product_id
    join v4.lessons l on l.bot_id = a.bot_id and l.product_id = a.product_id
    where a.bot_id = p_bot_id and a.buyer_id = p_buyer_id and a.status = 'active'
      and (a.ends_at is null or a.ends_at > p_now)
    order by l.id, a.created_at desc, a.id
  ) x
  order by x.created_at desc, x.product_id, x."position", x.lesson_id
$$;

drop function if exists v4.cabinet_lessons(uuid, text, timestamptz);
create function v4.cabinet_lessons(
  p_bot_id uuid, p_token_sha256 text, p_now timestamptz default now()
) returns table (access_id uuid, lesson_id uuid, title text, "position" integer,
                 opens_at timestamptz, open boolean, done boolean, body text, link text)
language plpgsql stable security invoker set search_path = v4, pg_temp as $$
declare
  buyer uuid;
begin
  select cl.buyer_id into buyer from v4.cabinet_links cl
  where cl.token_sha256 = lower(p_token_sha256) and cl.bot_id = p_bot_id and cl.expires_at > p_now;
  if buyer is null then return; end if;
  return query
  select x.access_id, x.lesson_id, x.title, x."position", x.opens_at, x.opens_at <= p_now, x.done,
    case when x.opens_at <= p_now then x.body end,
    case when x.opens_at <= p_now then x.link end
  from (
    select a.id as access_id, a.created_at, l.id as lesson_id, l.title, l."position", l.body, l.link,
      v4.course_start(a.id) + make_interval(days => coalesce(l.open_day, 0)) as opens_at,
      exists (select 1 from v4.lesson_progress g where g.buyer_id = buyer and g.lesson_id = l.id) as done
    from v4.access a
    join v4.lessons l on l.bot_id = a.bot_id and l.product_id = a.product_id
    where a.bot_id = p_bot_id and a.buyer_id = buyer and a.status = 'active'
      and (a.ends_at is null or a.ends_at > p_now)
  ) x
  order by x.created_at desc, x.access_id, x."position", x.lesson_id;
end $$;

drop function if exists v4.list_lessons(uuid);
create function v4.list_lessons(p_bot_id uuid)
returns table (id uuid, product_id uuid, title text, "position" integer, open_day integer,
               body text, link text)
language sql stable as $$
  select id, product_id, title, "position", open_day, body, link
  from v4.lessons
  where bot_id = p_bot_id
  order by product_id, "position", id
$$;

revoke all on function v4.buyer_lessons(uuid, uuid, timestamptz), v4.list_lessons(uuid)
  from public, anon, authenticated;
grant execute on function v4.buyer_lessons(uuid, uuid, timestamptz), v4.list_lessons(uuid)
  to service_role, tenant_bot;
revoke all on function v4.cabinet_lessons(uuid, text, timestamptz)
  from public, anon, authenticated, tenant_bot;
grant execute on function v4.cabinet_lessons(uuid, text, timestamptz) to service_role;

revoke update (quiz) on v4.lessons from service_role, tenant_bot;
alter table v4.lessons drop column if exists quiz;
update v4.schema_version set version = 155, updated_at = now() where id and version = 156;
