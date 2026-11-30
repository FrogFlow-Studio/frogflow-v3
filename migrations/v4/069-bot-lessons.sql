-- Уроки в боте (план, курсы). В 067 уроки стали видны в кабинете по ссылке, а в
-- чате бота ученик их не видел: кнопка «Открыть» (lesson:<id>) никем не
-- обрабатывалась, уведомление «открылся урок» вело в никуда. Теперь бот по слову
-- «уроки» и по кнопке показывает уроки ученика: открытые — с текстом и ссылкой,
-- закрытые — с датой открытия; «Пройдено» из чата. Схема только v4.

-- Уроки ученика по всем живым доступам к курсам: текст и ссылка — только у открытых.
create or replace function v4.buyer_lessons(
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
    where a.bot_id = p_bot_id and a.buyer_id = p_buyer_id and a.status = 'active' and a.kind = 'club'
      and (a.ends_at is null or a.ends_at > p_now)
    order by l.id, a.created_at desc, a.id
  ) x
  order by x.created_at desc, x.product_id, x."position", x.lesson_id
$$;

-- «Пройдено» из чата. Итог: ok, already, closed (урок ещё не открылся), no_access.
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

revoke all on function v4.buyer_lessons(uuid, uuid, timestamptz),
  v4.buyer_complete_lesson(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function v4.buyer_lessons(uuid, uuid, timestamptz),
  v4.buyer_complete_lesson(uuid, uuid, uuid, timestamptz) to service_role, tenant_bot;

-- Проверка (должна вернуть 2):
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('buyer_lessons', 'buyer_complete_lesson');
