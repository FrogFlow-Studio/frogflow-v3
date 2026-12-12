-- v4/117: курс с вечным доступом и перенос уроков курсов v3 (разбор 17.10,
-- решение Якова 12.12: «уроки оставить, добавить вечный доступ и перенос уроков v3;
-- тесты и домашние задания — потом»).
--
-- Курс без срока — товар-файл с уроками: доступ к файлу у v4 бессрочный (004), а
-- уроки, потоки, кабинет и бот раньше брали только клуб (доступ со сроком). Теперь
-- уроки и потоки заводятся и у товара-файла (не вещи), ученик видит их в кабинете и
-- в боте, «Пройдено» работает так же. Клуб — как был.
--
-- v4.carry_course — перенос одного курса v3 при переезде (shop-carry, область
-- courses): уроки (название, текст, ссылка, день открытия), потоки и пройденные
-- уроки учеников. id уроков и потоков считаются из id v3, повтор ничего не задваивает.
-- Курс с тарифами (вариантами) получает уроки у товара и у каждого варианта: доступ
-- v3 к курсу лежит там, где его купили. Схема только v4.

-- Урок — у клуба или у товара-файла, не у вещи и не у сертификата.
create or replace function v4.lesson_product(p_bot_id uuid, p_product_id uuid)
returns boolean language sql stable security invoker set search_path = v4, pg_temp as $$
  select exists (select 1 from v4.products p
                 where p.bot_id = p_bot_id and p.id = p_product_id
                   and p.kind in ('file', 'club') and not p.physical)
$$;

create or replace function v4.add_lesson(
  p_bot_id uuid, p_product_id uuid, p_title text, p_position integer
) returns uuid language plpgsql as $$
declare
  lid uuid;
  pos integer;
begin
  if not v4.lesson_product(p_bot_id, p_product_id) then
    raise exception using errcode = 'P0001', message = 'v4:product_not_found'; end if;
  if coalesce(p_title, '') = '' then
    raise exception using errcode = 'P0001', message = 'v4:bad_status'; end if;
  perform 1 from v4.products where id = p_product_id and bot_id = p_bot_id for update;
  pos := p_position;
  if pos is null or pos <= 0 or exists (
    select 1 from v4.lessons where product_id = p_product_id and position = pos
  ) then
    select coalesce(max(position), 0) + 1 into pos from v4.lessons where product_id = p_product_id;
  end if;
  insert into v4.lessons (bot_id, product_id, title, position)
  values (p_bot_id, p_product_id, p_title, pos)
  returning id into lid;
  return lid;
end $$;

create or replace function v4.append_lesson(p_bot_id uuid, p_product_id uuid, p_title text)
returns uuid language plpgsql as $$
declare
  lid uuid;
  pos integer;
begin
  if coalesce(btrim(p_title), '') = '' then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  if not v4.lesson_product(p_bot_id, p_product_id) then
    raise exception using errcode = 'P0001', message = 'v4:product_not_found';
  end if;
  perform 1 from v4.products where id = p_product_id and bot_id = p_bot_id for update;
  select coalesce(max("position"), 0) + 1 into pos from v4.lessons where product_id = p_product_id;
  insert into v4.lessons (bot_id, product_id, title, position)
  values (p_bot_id, p_product_id, btrim(p_title), pos)
  returning id into lid;
  return lid;
end $$;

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
   where p.bot_id = p_bot_id and p.id = p_product_id and p.kind in ('file', 'club')
     and not p.physical and p.status = 'active'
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

-- Кабинет: уроки по всем живым доступам с уроками (клуб и бессрочный курс).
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
    where a.bot_id = p_bot_id and a.buyer_id = buyer and a.status = 'active'
      and (a.ends_at is null or a.ends_at > p_now)
  ) x
  order by x.created_at desc, x.access_id, x."position", x.lesson_id;
end $$;

-- Бот: то же для чата.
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
    where a.bot_id = p_bot_id and a.buyer_id = p_buyer_id and a.status = 'active'
      and (a.ends_at is null or a.ends_at > p_now)
    order by l.id, a.created_at desc, a.id
  ) x
  order by x.created_at desc, x.product_id, x."position", x.lesson_id
$$;

-- Перенос курса v3. p_course: {product_id, lessons:[{key,title,body,link,open_day}],
-- streams:[{key,title,starts_at,enroll_until}], done:[{item,lessons:[key]}]}.
-- Итог: {targets, lessons, streams, done, no_access}. Повтор вставляет ноль.
create or replace function v4.carry_course(p_bot_id uuid, p_course jsonb)
returns jsonb language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  prod uuid := (p_course->>'product_id')::uuid;
  t uuid;
  l jsonb;
  s jsonb;
  d jsonb;
  k jsonb;
  i integer;
  pos integer;
  lid uuid;
  acc record;
  n_targets integer := 0;
  n_lessons integer := 0;
  n_streams integer := 0;
  n_done integer := 0;
  n_no_access integer := 0;
  wrote integer;
  lnk text;
  dy integer;
begin
  for t in
    select p.id from v4.products p
    where p.bot_id = p_bot_id and (p.id = prod or p.parent_id = prod)
      and p.kind in ('file', 'club') and not p.physical
    order by (p.id <> prod), p.id
  loop
    n_targets := n_targets + 1;
    perform 1 from v4.products where id = t and bot_id = p_bot_id for update;
    i := 0;
    for l in select * from jsonb_array_elements(coalesce(p_course->'lessons', '[]'::jsonb)) loop
      i := i + 1;
      lid := md5('v4lesson:' || p_bot_id || ':' || t || ':' || (l->>'key'))::uuid;
      if exists (select 1 from v4.lessons where id = lid) then continue; end if;
      if coalesce(btrim(l->>'title'), '') = '' then continue; end if;
      pos := i;
      if exists (select 1 from v4.lessons where product_id = t and position = pos) then
        select coalesce(max(position), 0) + 1 into pos from v4.lessons where product_id = t;
      end if;
      lnk := nullif(btrim(coalesce(l->>'link', '')), '');
      if lnk is not null and (char_length(lnk) > 500 or lnk !~ '^https://[^\s]+$') then lnk := null; end if;
      dy := nullif((l->>'open_day')::integer, 0);
      if dy is not null and (dy < 0 or dy > 365) then dy := null; end if;
      insert into v4.lessons (id, bot_id, product_id, title, position, body, link, open_day)
      values (lid, p_bot_id, t, left(btrim(l->>'title'), 200), pos,
              left(nullif(btrim(coalesce(l->>'body', '')), ''), 4000), lnk, dy);
      n_lessons := n_lessons + 1;
    end loop;
    for s in select * from jsonb_array_elements(coalesce(p_course->'streams', '[]'::jsonb)) loop
      if coalesce(btrim(s->>'title'), '') = '' or s->>'starts_at' is null then continue; end if;
      if (s->>'enroll_until') is not null
         and (s->>'enroll_until')::timestamptz > (s->>'starts_at')::timestamptz + interval '365 days' then
        continue;
      end if;
      if (select count(*) from v4.course_streams where bot_id = p_bot_id and product_id = t) >= 20 then
        continue;
      end if;
      insert into v4.course_streams (id, bot_id, product_id, title, starts_at, enroll_until, created_by)
      values (md5('v4stream:' || p_bot_id || ':' || t || ':' || (s->>'key'))::uuid, p_bot_id, t,
              left(btrim(s->>'title'), 80), (s->>'starts_at')::timestamptz,
              (s->>'enroll_until')::timestamptz, 'transfer')
      on conflict (id) do nothing;
      get diagnostics wrote = row_count;
      n_streams := n_streams + wrote;
    end loop;
  end loop;

  for d in select * from jsonb_array_elements(coalesce(p_course->'done', '[]'::jsonb)) loop
    select a.buyer_id, a.product_id into acc from v4.access a
    where a.bot_id = p_bot_id and a.id = md5('v4access:item:' || (d->>'item'))::uuid;
    if not found then n_no_access := n_no_access + 1; continue; end if;
    for k in select * from jsonb_array_elements(coalesce(d->'lessons', '[]'::jsonb)) loop
      lid := md5('v4lesson:' || p_bot_id || ':' || acc.product_id || ':' || (k #>> '{}'))::uuid;
      if not exists (select 1 from v4.lessons where id = lid and bot_id = p_bot_id) then continue; end if;
      insert into v4.lesson_progress (bot_id, buyer_id, lesson_id)
      values (p_bot_id, acc.buyer_id, lid)
      on conflict do nothing;
      get diagnostics wrote = row_count;
      n_done := n_done + wrote;
    end loop;
  end loop;

  return jsonb_build_object('targets', n_targets, 'lessons', n_lessons, 'streams', n_streams,
                            'done', n_done, 'no_access', n_no_access);
end $$;

revoke all on function v4.lesson_product(uuid, uuid), v4.carry_course(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function v4.lesson_product(uuid, uuid), v4.carry_course(uuid, jsonb)
  to service_role, tenant_bot;

select v4.bump_schema(117);

-- Проверка (должно вернуть 117 и 2):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('lesson_product', 'carry_course');
