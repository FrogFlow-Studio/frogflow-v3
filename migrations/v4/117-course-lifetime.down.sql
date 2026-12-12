-- Откат v4/117: уроки и потоки снова только у клуба, переноса курсов v3 нет.
-- Уже перенесённые уроки и потоки у товаров-файлов остаются в таблицах (их видно
-- в панели), но ученики их не видят, пока 117 не накатят снова.

drop function if exists v4.carry_course(uuid, jsonb);

create or replace function v4.add_lesson(
  p_bot_id uuid, p_product_id uuid, p_title text, p_position integer
) returns uuid language plpgsql as $$
declare
  lid uuid;
  pos integer;
begin
  if not exists (select 1 from v4.products where id = p_product_id and bot_id = p_bot_id and kind = 'club') then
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
  perform 1 from v4.products
   where id = p_product_id and bot_id = p_bot_id and kind = 'club'
   for update;
  if not found then raise exception using errcode = 'P0001', message = 'v4:product_not_found'; end if;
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

drop function if exists v4.lesson_product(uuid, uuid);

update v4.schema_version set version = 116, updated_at = now() where id and version = 117;
