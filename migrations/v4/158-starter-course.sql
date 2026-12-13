-- 158: пример курса в наборе примеров ниши (этап 10.7, как в v3
-- core/templates/apply). В 137 курс с уроками не клался, а у онлайн-школы в
-- шаблоне ниши товаров нет вовсе — набор для неё падал «пустым списком».
-- Теперь у примера могут быть уроки (lessons: [{title, body, open_day}]) и
-- поток (stream: {title, in_days}): поток начинается через in_days дней в
-- 10:00 по часам магазина. Всё по-прежнему одним вызовом, только в магазин
-- без товаров и архивным: продавец правит и нажимает «Показать покупателям».

create or replace function v4.add_starter(p_bot_id uuid, p_items jsonb)
returns integer language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  it jsonb;
  l jsonb;
  pid uuid;
  pos integer;
  dy integer;
  days integer;
  tz text;
  n integer := 0;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0
     or jsonb_array_length(p_items) > 20 then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  select coalesce(nullif(s.timezone, ''), 'Asia/Almaty') into tz
  from v4.shops s where s.bot_id = p_bot_id for update;
  if not found then raise exception using errcode = 'P0001', message = 'v4:shop_not_found'; end if;
  if exists (select 1 from v4.products where bot_id = p_bot_id) then
    raise exception using errcode = 'P0001', message = 'v4:catalog_not_empty';
  end if;
  for it in select value from jsonb_array_elements(p_items) loop
    if coalesce(it->>'title', '') = '' or (it->>'price_minor') is null
       or (it->>'price_minor')::bigint < 0
       or jsonb_typeof(coalesce(it->'lessons', '[]'::jsonb)) <> 'array'
       or jsonb_array_length(coalesce(it->'lessons', '[]'::jsonb)) > 20 then
      raise exception using errcode = 'P0001', message = 'v4:bad_status';
    end if;
    -- Курс — не вещь: у вещи уроков не бывает (lesson_product, 117).
    if jsonb_array_length(coalesce(it->'lessons', '[]'::jsonb)) > 0
       and coalesce((it->>'physical')::boolean, false) then
      raise exception using errcode = 'P0001', message = 'v4:bad_status';
    end if;
    insert into v4.products (bot_id, title, kind, base_price_minor, description, physical,
                             status, archived_at)
    values (p_bot_id, it->>'title', 'file', (it->>'price_minor')::bigint, it->>'description',
            coalesce((it->>'physical')::boolean, false), 'archived', now())
    returning id into pid;
    pos := 0;
    for l in select value from jsonb_array_elements(coalesce(it->'lessons', '[]'::jsonb)) loop
      if coalesce(btrim(l->>'title'), '') = '' then
        raise exception using errcode = 'P0001', message = 'v4:bad_status';
      end if;
      dy := nullif((l->>'open_day')::integer, 0);
      if dy is not null and (dy < 0 or dy > 365) then
        raise exception using errcode = 'P0001', message = 'v4:bad_status';
      end if;
      pos := pos + 1;
      insert into v4.lessons (bot_id, product_id, title, position, body, open_day)
      values (p_bot_id, pid, left(btrim(l->>'title'), 200), pos,
              left(nullif(btrim(coalesce(l->>'body', '')), ''), 4000), dy);
    end loop;
    if it ? 'stream' then
      days := (it->'stream'->>'in_days')::integer;
      if coalesce(btrim(it->'stream'->>'title'), '') = '' or days is null
         or days < 1 or days > 60 then
        raise exception using errcode = 'P0001', message = 'v4:bad_status';
      end if;
      insert into v4.course_streams (bot_id, product_id, title, starts_at, enroll_until, created_by)
      values (p_bot_id, pid, left(btrim(it->'stream'->>'title'), 80),
              (date_trunc('day', now() at time zone tz)
                 + make_interval(days => days, hours => 10)) at time zone tz,
              null, 'starter');
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

select v4.bump_schema(158);

-- Проверка:
-- select version from v4.schema_version where id;   -- 158
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'v4' and p.proname = 'add_starter';   -- 1
