-- 157: эфиры курса в v4 (как эфиры потока в v3, core/courses/live.ts и крон
-- course-lives). Живое занятие по расписанию — вебинар в Zoom, Google Meet или
-- Telegram. В v4 эфиров не было совсем (cron-parity: «course-lives — todo»).
--
-- Эфир принадлежит курсу (товар с уроками, 117: файл или клуб), а если задан поток — только его ученикам
-- (поток доступа считается как в 066: course_start(access) = старт потока).
-- Ученик с действующим доступом видит расписание в чате («эфиры»); ссылка
-- открывается за 15 минут до начала и пока эфир идёт (длительность своя или
-- 3 часа), запись — с начала эфира. Напоминания: за сутки (днём по поясу
-- магазина), за час (в любое время), «запись готова» (днём, только тем, кто купил
-- до начала эфира, и не позже 7 дней после него). Одно на доступ и эфир: ключ
-- notify; перенос эфира меняет ключ напоминаний, правка ссылки записи — нет.
-- Instagram и WhatsApp — только в открытом окне ответа, как «урок открылся».
--
-- Схема public не меняется: всё в схеме v4.

create table if not exists v4.course_lives (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null,
  product_id uuid not null,
  stream_id uuid,
  title text not null check (char_length(title) between 1 and 200),
  starts_at timestamptz not null,
  duration_min integer check (duration_min is null or duration_min between 15 and 720),
  link text check (link is null or (link ~ '^https://' and char_length(link) <= 500)),
  recording text check (recording is null or (recording ~ '^https://' and char_length(recording) <= 500)),
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (bot_id, id),
  foreign key (bot_id, product_id) references v4.products (bot_id, id) on delete cascade,
  foreign key (bot_id, stream_id) references v4.course_streams (bot_id, id) on delete cascade
);
create index if not exists course_lives_product on v4.course_lives (product_id, starts_at);
create index if not exists course_lives_soon on v4.course_lives (bot_id, starts_at);

alter table v4.course_lives enable row level security;
drop policy if exists tenant_isolation on v4.course_lives;
create policy tenant_isolation on v4.course_lives for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.course_lives from public, anon, authenticated, tenant_bot;
grant select, insert, update, delete on v4.course_lives to service_role, tenant_bot;

-- Записать эфир: тот же id — правка (повтор запроса, двойной клик), новый —
-- добавление, пока у курса (потока) не больше 30. Итог: ok, no_product,
-- no_stream, bad_live, too_many.
create or replace function v4.save_live(
  p_bot_id uuid, p_product_id uuid, p_stream_id uuid, p_id uuid, p_title text,
  p_starts_at timestamptz, p_duration_min integer, p_link text, p_recording text, p_by text
) returns text language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  t text := btrim(coalesce(p_title, ''));
  l text := nullif(btrim(coalesce(p_link, '')), '');
  rec text := nullif(btrim(coalesce(p_recording, '')), '');
begin
  if coalesce(length(btrim(p_by)), 0) = 0 then
    raise exception using errcode = 'P0001', message = 'v4:reason_required';
  end if;
  perform 1 from v4.products p
   where p.bot_id = p_bot_id and p.id = p_product_id and p.kind in ('file', 'club')
     and not p.physical
   for update;
  if not found then return 'no_product'; end if;
  if p_stream_id is not null and not exists (
       select 1 from v4.course_streams s
        where s.bot_id = p_bot_id and s.id = p_stream_id and s.product_id = p_product_id) then
    return 'no_stream';
  end if;
  if p_id is null or char_length(t) not between 1 and 200 or p_starts_at is null
     or (p_duration_min is not null and p_duration_min not between 15 and 720)
     or (l is not null and (l !~ '^https://' or char_length(l) > 500))
     or (rec is not null and (rec !~ '^https://' or char_length(rec) > 500)) then
    return 'bad_live';
  end if;
  update v4.course_lives
     set stream_id = p_stream_id, title = t, starts_at = p_starts_at,
         duration_min = p_duration_min, link = l, recording = rec, updated_at = now()
   where bot_id = p_bot_id and id = p_id and product_id = p_product_id;
  if found then return 'ok'; end if;
  if exists (select 1 from v4.course_lives where id = p_id) then return 'bad_live'; end if;
  if (select count(*) from v4.course_lives
       where bot_id = p_bot_id and product_id = p_product_id
         and stream_id is not distinct from p_stream_id) >= 30 then
    return 'too_many';
  end if;
  insert into v4.course_lives (id, bot_id, product_id, stream_id, title, starts_at, duration_min,
                               link, recording, created_by)
  values (p_id, p_bot_id, p_product_id, p_stream_id, t, p_starts_at, p_duration_min, l, rec,
          btrim(p_by));
  return 'ok';
end $$;

create or replace function v4.delete_live(p_bot_id uuid, p_id uuid)
returns boolean language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  delete from v4.course_lives where bot_id = p_bot_id and id = p_id;
  return found;
end $$;

-- Эфиры курса для панели (со ссылками — это видит только продавец).
create or replace function v4.list_lives(p_bot_id uuid, p_product_id uuid)
returns table (id uuid, stream_id uuid, title text, starts_at timestamptz, duration_min integer,
               link text, recording text)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select l.id, l.stream_id, l.title, l.starts_at, l.duration_min, l.link, l.recording
  from v4.course_lives l
  where l.bot_id = p_bot_id and l.product_id = p_product_id
  order by l.starts_at, l.id
$$;

-- Эфиры ученика: только по действующему доступу и своему потоку. Ссылка — только
-- у открытого (за 15 минут до начала и пока идёт), запись — с начала эфира.
create or replace function v4.buyer_lives(
  p_bot_id uuid, p_buyer_id uuid, p_now timestamptz default now()
) returns table (course text, live_id uuid, title text, starts_at timestamptz, status text,
                 link text, recording text, has_link boolean)
language sql stable security invoker set search_path = v4, pg_temp as $$
  with acc as (
    select distinct on (a.product_id) a.id, a.product_id
    from v4.access a
    where a.bot_id = p_bot_id and a.buyer_id = p_buyer_id and a.status = 'active'
      and (a.ends_at is null or a.ends_at > p_now)
    order by a.product_id, a.created_at desc, a.id
  ), x as (
    select p.title as course, l.id, l.title, l.starts_at, l.link, l.recording,
      case when p_now < l.starts_at - interval '15 minutes' then 'upcoming'
           when p_now < l.starts_at + make_interval(mins => coalesce(l.duration_min, 180)) then 'open'
           else 'past' end as status
    from acc
    join v4.products p on p.bot_id = p_bot_id and p.id = acc.product_id
    join v4.course_lives l on l.bot_id = p_bot_id and l.product_id = acc.product_id
    left join v4.course_streams s on s.bot_id = p_bot_id and s.id = l.stream_id
    where l.stream_id is null or v4.course_start(acc.id) = s.starts_at
  )
  select x.course, x.id, x.title, x.starts_at, x.status,
    case when x.status = 'open' then x.link end,
    case when p_now >= x.starts_at then x.recording end,
    x.link is not null
  from x
  order by x.starts_at, x.id
$$;

-- Напоминания об эфирах (крон tick, пара v3 course-lives). Итог: сколько поставлено.
create or replace function v4.remind_lives(p_bot_id uuid, p_now timestamptz default now())
returns integer language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  tz text;
  h integer;
  day_ok boolean;
  r record;
  n integer := 0;
  key text;
begin
  select timezone into tz from v4.shops where bot_id = p_bot_id;
  if tz is null then return 0; end if;
  h := extract(hour from (p_now at time zone tz))::integer;
  day_ok := h >= 10 and h < 20;
  for r in
    select y.* from (
      select x.*,
        case
          when x.starts_at > p_now and x.starts_at <= p_now + interval '1 hour' then 'live_hour'
          when x.starts_at > p_now + interval '1 hour' and x.starts_at <= p_now + interval '24 hours'
               and day_ok then 'live_day'
          when x.recording is not null and x.starts_at <= p_now and x.bought_at < x.starts_at
               and day_ok then 'live_rec'
        end as what
      from (
        select distinct on (a.buyer_id, l.id)
          a.id as access_id, a.buyer_id, a.created_at as bought_at, p.title as course,
          l.id as live_id, l.title as live, l.starts_at, l.recording, l.link is not null as has_link,
          v4.buyer_address(p_bot_id, a.buyer_id) as addr
        from v4.course_lives l
        join v4.products p on p.bot_id = l.bot_id and p.id = l.product_id
        join v4.access a on a.bot_id = l.bot_id and a.product_id = l.product_id
        left join v4.orders o on o.bot_id = a.bot_id and o.id = a.order_id
        left join v4.course_streams s on s.bot_id = l.bot_id and s.id = l.stream_id
        where l.bot_id = p_bot_id
          and l.starts_at > p_now - interval '7 days'
          and l.starts_at <= p_now + interval '24 hours'
          and a.status = 'active' and a.created_at <= p_now
          and (a.ends_at is null or a.ends_at > p_now)
          and not coalesce(o.is_test, false)
          and (l.stream_id is null or v4.course_start(a.id) = s.starts_at)
        order by a.buyer_id, l.id, a.created_at, a.id
      ) x
    ) y
    where y.what is not null
      and y.addr is not null
      and v4.reply_window_open(p_bot_id, y.addr ->> 'channel', y.addr ->> 'external_id', p_now)
      and v4.buyer_block(p_bot_id, y.buyer_id) is null
    order by y.starts_at, y.access_id, y.live_id
    limit 200
  loop
    key := r.what || ':' || r.access_id || ':' || r.live_id
           || case when r.what = 'live_rec' then ''
                   else ':' || extract(epoch from r.starts_at)::bigint end;
    if exists (select 1 from v4.notifications k where k.bot_id = p_bot_id and k.dedupe_key = key) then
      continue;
    end if;
    if v4.notify(p_bot_id, 'buyer', 'now', r.what, key, null, null,
         jsonb_build_object('buyer_id', r.buyer_id, 'course', r.course, 'live', r.live,
                            'has_link', r.has_link,
                            'at', to_char(r.starts_at at time zone tz, 'DD.MM.YYYY HH24:MI'))) then
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- Перенос эфиров из v3 (ключ — id эфира v3): эфиры потока v3 — к перенесённому
-- потоку (117: id потока md5 от ключа), у товара курса и его тарифов. Повтор
-- переноса правку в v4 не затирает. p_lives: [{id, stream, title, starts_at,
-- duration_min?, link?, recording?}]. Итог: сколько эфиров записано.
create or replace function v4.carry_lives(p_bot_id uuid, p_product_id uuid, p_lives jsonb)
returns integer language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  t uuid;
  e jsonb;
  sid uuid;
  n integer := 0;
  wrote integer;
begin
  for t in
    select p.id from v4.products p
    where p.bot_id = p_bot_id and p.kind in ('file', 'club') and not p.physical
      and (p.id = p_product_id or p.parent_id = p_product_id)
    order by p.id
  loop
    for e in select * from jsonb_array_elements(coalesce(p_lives, '[]'::jsonb)) loop
      sid := null;
      if coalesce(e->>'stream', '') <> '' then
        select s.id into sid from v4.course_streams s
         where s.bot_id = p_bot_id and s.product_id = t
           and s.id = md5('v4stream:' || p_bot_id || ':' || t || ':' || (e->>'stream'))::uuid;
        if sid is null then continue; end if;
      end if;
      begin
        insert into v4.course_lives (id, bot_id, product_id, stream_id, title, starts_at,
                                     duration_min, link, recording, created_by)
        values (md5('v4live:' || p_bot_id || ':' || t || ':' || coalesce(e->>'id', ''))::uuid,
                p_bot_id, t, sid, btrim(e->>'title'), (e->>'starts_at')::timestamptz,
                nullif(e->>'duration_min', '')::integer, nullif(e->>'link', ''),
                nullif(e->>'recording', ''), 'transfer:v3')
        on conflict (id) do nothing;
        get diagnostics wrote = row_count;
        n := n + wrote;
      exception when check_violation or not_null_violation or invalid_text_representation
                     or datetime_field_overflow or invalid_datetime_format then
        null;
      end;
    end loop;
  end loop;
  return n;
end $$;

revoke all on function v4.save_live(uuid, uuid, uuid, uuid, text, timestamptz, integer, text, text, text),
  v4.delete_live(uuid, uuid),
  v4.list_lives(uuid, uuid),
  v4.buyer_lives(uuid, uuid, timestamptz),
  v4.remind_lives(uuid, timestamptz),
  v4.carry_lives(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function v4.save_live(uuid, uuid, uuid, uuid, text, timestamptz, integer, text, text, text),
  v4.delete_live(uuid, uuid),
  v4.list_lives(uuid, uuid),
  v4.buyer_lives(uuid, uuid, timestamptz),
  v4.carry_lives(uuid, uuid, jsonb) to service_role, tenant_bot;
grant execute on function v4.remind_lives(uuid, timestamptz) to service_role;

select v4.bump_schema(157);

-- Проверка (должно вернуть 157, 1 и 6):
-- select v4.schema_version();
-- select count(*) from information_schema.tables
--  where table_schema = 'v4' and table_name = 'course_lives';
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('save_live', 'delete_live', 'list_lives',
--    'buyer_lives', 'remind_lives', 'carry_lives');
