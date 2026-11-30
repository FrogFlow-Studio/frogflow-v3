-- Уроки у ученика (продолжение 066): у урока v4 было только название, ученик его
-- нигде не открывал. Теперь у урока текст (до 4000 знаков) и ссылка (https, до 500:
-- видео, документ); кабинет покупателя по ссылке (013) показывает уроки курса —
-- открытые с текстом и ссылкой и кнопкой «Пройдено», закрытые с датой открытия.
-- Текст и ссылка закрытого урока наружу не уходят. Схема только v4.

alter table v4.lessons add column if not exists body text
  check (body is null or char_length(body) <= 4000);
alter table v4.lessons add column if not exists link text
  check (link is null or (char_length(link) <= 500 and link ~ '^https://[^\s]+$'));
grant update (body, link) on v4.lessons to service_role, tenant_bot;

-- Текст и ссылка урока. Пусто — убрать. Итог: ok, no_lesson, bad_link, too_long.
create or replace function v4.set_lesson_content(
  p_bot_id uuid, p_lesson_id uuid, p_body text, p_link text, p_by text
) returns text language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  b text := nullif(btrim(coalesce(p_body, '')), '');
  k text := nullif(btrim(coalesce(p_link, '')), '');
begin
  if coalesce(length(btrim(p_by)), 0) = 0 then
    raise exception using errcode = 'P0001', message = 'v4:reason_required';
  end if;
  if char_length(coalesce(b, '')) > 4000 then return 'too_long'; end if;
  if k is not null and (char_length(k) > 500 or k !~ '^https://[^\s]+$') then return 'bad_link'; end if;
  update v4.lessons set body = b, link = k where bot_id = p_bot_id and id = p_lesson_id;
  if not found then return 'no_lesson'; end if;
  return 'ok';
end $$;

-- Уроки магазина для панели: с днём открытия, текстом и ссылкой.
drop function if exists v4.list_lessons(uuid);
create or replace function v4.list_lessons(p_bot_id uuid)
returns table (id uuid, product_id uuid, title text, "position" integer, open_day integer,
               body text, link text)
language sql stable as $$
  select id, product_id, title, "position", open_day, body, link
  from v4.lessons
  where bot_id = p_bot_id
  order by product_id, "position", id
$$;

-- Уроки в кабинете по ссылке: курсы покупателя с живым доступом. Текст и ссылка —
-- только у открытого урока. Неверная или старая ссылка — пусто.
create or replace function v4.cabinet_lessons(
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
    where a.bot_id = p_bot_id and a.buyer_id = buyer and a.status = 'active' and a.kind = 'club'
      and (a.ends_at is null or a.ends_at > p_now)
  ) x
  order by x.created_at desc, x.access_id, x."position", x.lesson_id;
end $$;

-- «Пройдено» из кабинета. Итог: ok, already, closed (урок ещё не открылся), no_access.
create or replace function v4.cabinet_complete(
  p_bot_id uuid, p_token_sha256 text, p_lesson_id uuid, p_now timestamptz default now()
) returns text language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  buyer uuid;
  wrote boolean;
begin
  select cl.buyer_id into buyer from v4.cabinet_links cl
  where cl.token_sha256 = lower(p_token_sha256) and cl.bot_id = p_bot_id and cl.expires_at > p_now;
  if buyer is null then return 'no_access'; end if;
  begin
    wrote := v4.complete_lesson(p_bot_id, buyer, p_lesson_id, p_now);
  exception when sqlstate 'P0001' then
    if sqlerrm = 'v4:lesson_closed' then return 'closed'; end if;
    return 'no_access';
  end;
  return case when wrote then 'ok' else 'already' end;
end $$;

revoke all on function v4.set_lesson_content(uuid, uuid, text, text, text), v4.list_lessons(uuid)
  from public, anon, authenticated;
grant execute on function v4.set_lesson_content(uuid, uuid, text, text, text), v4.list_lessons(uuid)
  to service_role, tenant_bot;
revoke all on function v4.cabinet_lessons(uuid, text, timestamptz),
  v4.cabinet_complete(uuid, text, uuid, timestamptz) from public, anon, authenticated, tenant_bot;
grant execute on function v4.cabinet_lessons(uuid, text, timestamptz),
  v4.cabinet_complete(uuid, text, uuid, timestamptz) to service_role;

-- Проверка (должна вернуть 2 и 4):
-- select (select count(*) from information_schema.columns
--          where table_schema = 'v4' and table_name = 'lessons' and column_name in ('body', 'link')) as cols,
--        (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--          where n.nspname = 'v4' and p.proname in ('set_lesson_content', 'list_lessons',
--            'cabinet_lessons', 'cabinet_complete')) as fns;
