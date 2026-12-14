-- v4/172: урок сообщением боту, как v3 delivery.lessons_by_bot (план 14.12, п. 6).
--
-- В v3 продавец присылает своему боту в личку ссылку на видео с подписью
-- «1.2 Материалы» — урок добавляется в курс (src/channels/telegram/lesson-by-bot.ts).
-- 14.12 включено у 1 из 11 живых магазинов; видео файлом (Telegram file_id) нет ни
-- в одном живом курсе, а у урока v4 есть только текст и ссылка (067). Поэтому в v4 —
-- ссылкой: видео файлом бот не принимает и говорит прислать ссылку.
--  * v4.shops.lessons_by_bot — включено ли (по умолчанию нет);
--  * set_lessons_by_bot / lessons_by_bot — запись и чтение (панель, помощник,
--    перенос из v3 — src/v4/transfer/shop-carry.ts);
--  * bot_lesson_courses — курсы магазина с уроками (товар-файл или клуб, 117);
--  * add_bot_lesson — урок: в урок p_target (номер из подписи, найден в коде),
--    в последний урок с той же подписью или новым в конец курса. Ссылка уже
--    есть в курсе — again; 100 уроков — full; 10 ссылок в уроке — videos_full.
--    Первая ссылка урока — в link, следующие — строкой в конец текста урока.
-- Схема public не меняется. Файлы 001–171 не меняем.

alter table v4.shops add column if not exists lessons_by_bot boolean not null default false;

create or replace function v4.set_lessons_by_bot(p_bot_id uuid, p_on boolean)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  update v4.shops set lessons_by_bot = coalesce(p_on, false) where bot_id = p_bot_id;
  if not found then raise exception using errcode = 'P0001', message = 'v4:shop_not_found'; end if;
  return coalesce(p_on, false);
end $$;

create or replace function v4.lessons_by_bot(p_bot_id uuid)
returns boolean language sql stable security invoker set search_path = v4, pg_temp as $$
  select coalesce((select lessons_by_bot from v4.shops where bot_id = p_bot_id), false)
$$;

-- Курсы для урока из бота: товар-файл или клуб с хотя бы одним уроком, по названию.
create or replace function v4.bot_lesson_courses(p_bot_id uuid)
returns table (id uuid, title text)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select p.id, p.title from v4.products p
  where p.bot_id = p_bot_id and p.kind in ('file', 'club') and not p.physical
    and exists (select 1 from v4.lessons l where l.bot_id = p_bot_id and l.product_id = p.id)
  order by p.title, p.id
$$;

create or replace function v4.add_bot_lesson(
  p_bot_id uuid, p_product_id uuid, p_title text, p_link text, p_target uuid, p_fallback text
) returns jsonb language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  t text := left(nullif(btrim(regexp_replace(coalesce(p_title, ''), '\s+', ' ', 'g')), ''), 200);
  k text := btrim(coalesce(p_link, ''));
  cur v4.lessons;
  n integer;
  pos integer;
  lid uuid;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if char_length(k) > 500 or k !~ '^https://[^\s]+$' then
    return jsonb_build_object('ok', false, 'reason', 'bad_link');
  end if;
  if not v4.lesson_product(p_bot_id, p_product_id) then
    raise exception using errcode = 'P0001', message = 'v4:product_not_found';
  end if;
  -- Два урока из бота подряд в один курс — по очереди: номер и «уже есть» без гонки.
  perform 1 from v4.products where id = p_product_id and bot_id = p_bot_id for update;
  if exists (select 1 from v4.lessons l where l.bot_id = p_bot_id and l.product_id = p_product_id
             and (l.link = k or strpos(coalesce(l.body, ''), k) > 0)) then
    return jsonb_build_object('ok', false, 'reason', 'again');
  end if;
  if p_target is not null then
    select * into cur from v4.lessons l
    where l.id = p_target and l.bot_id = p_bot_id and l.product_id = p_product_id;
  elsif t is not null then
    select * into cur from v4.lessons l
    where l.bot_id = p_bot_id and l.product_id = p_product_id
    order by l.position desc limit 1;
    if cur.id is not null and cur.title is distinct from t then cur := null; end if;
  end if;
  if cur.id is not null then
    n := (cur.link is not null)::int
      + (select count(*) from regexp_matches(coalesce(cur.body, ''), 'https://', 'g'))::int;
    if n >= 10 then return jsonb_build_object('ok', false, 'reason', 'videos_full'); end if;
    if cur.link is null then
      update v4.lessons set link = k where id = cur.id;
    else
      if char_length(coalesce(cur.body || E'\n\n', '') || k) > 4000 then
        return jsonb_build_object('ok', false, 'reason', 'videos_full');
      end if;
      update v4.lessons set body = coalesce(body || E'\n\n', '') || k where id = cur.id;
    end if;
    return jsonb_build_object('ok', true, 'appended', true, 'lesson_id', cur.id, 'title', cur.title,
      'no', (select count(*) from v4.lessons l where l.product_id = p_product_id
             and l.position <= cur.position));
  end if;
  select count(*), coalesce(max(position), 0) into n, pos from v4.lessons
  where product_id = p_product_id;
  if n >= 100 then return jsonb_build_object('ok', false, 'reason', 'full'); end if;
  -- Без подписи — «Урок N» на языке продавца: p_fallback с {no} вместо номера.
  t := coalesce(t, replace(nullif(btrim(coalesce(p_fallback, '')), ''), '{no}', (n + 1)::text),
                'Урок ' || (n + 1));
  insert into v4.lessons (bot_id, product_id, title, position, link)
  values (p_bot_id, p_product_id, t, pos + 1, k)
  returning id into lid;
  return jsonb_build_object('ok', true, 'appended', false, 'lesson_id', lid, 'title', t, 'no', n + 1);
end $$;

revoke all on function v4.set_lessons_by_bot(uuid, boolean), v4.lessons_by_bot(uuid),
  v4.bot_lesson_courses(uuid), v4.add_bot_lesson(uuid, uuid, text, text, uuid, text)
  from public, anon, authenticated;
grant execute on function v4.set_lessons_by_bot(uuid, boolean), v4.lessons_by_bot(uuid),
  v4.bot_lesson_courses(uuid), v4.add_bot_lesson(uuid, uuid, text, text, uuid, text)
  to service_role, tenant_bot;

select v4.bump_schema(172);

-- Проверка (должно вернуть 172, 4 и false у любого магазина):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4'
--    and p.proname in ('set_lessons_by_bot', 'lessons_by_bot', 'bot_lesson_courses', 'add_bot_lesson');
-- select v4.lessons_by_bot(bot_id) from v4.shops limit 1;
