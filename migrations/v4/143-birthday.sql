-- v4/143: поздравление с днём рождения, как в v3 (этап 5: пара крона v3
-- fulfillment-reminder:birthdays, cron-parity).
--
-- В v3 (core/funnel/birthday, модуль funnel) покупателю в его день уходит текст
-- продавца с {name} и {promo}, один раз в год, днём (10–20 ч) по поясу магазина,
-- до 50 за проход; 29 февраля в невисокосный год — 28-го. День — «MM-DD» без года.
-- В v4 этого не было. Теперь:
--  * v4.buyers.birthday — «MM-DD»; ставит продавец на «Покупателях (v4)», переносит
--    перенос из bot_users.state.birthday v3;
--  * v4.birthday_greeting — настройка магазина (вкл., текст, промокод);
--  * queue_birthdays — ставит уведомление birthday; «один раз в год» — ключ
--    уведомления birthday:<покупатель>:<год>; заблокированным не пишет.
-- Денежные таблицы не меняются. Схема только v4.

alter table v4.buyers add column if not exists birthday text
  check (birthday ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$');

create table if not exists v4.birthday_greeting (
  bot_id uuid primary key references v4.shops (bot_id),
  enabled boolean not null default false,
  text text not null check (length(btrim(text)) between 1 and 2000),
  promo text not null default '' check (length(promo) <= 40),
  updated_at timestamptz not null default now()
);
alter table v4.birthday_greeting enable row level security;
drop policy if exists tenant_isolation on v4.birthday_greeting;
create policy tenant_isolation on v4.birthday_greeting for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.birthday_greeting from public, anon, authenticated, tenant_bot;
grant select on v4.birthday_greeting to service_role, tenant_bot;

create or replace function v4.set_birthday_greeting(
  p_bot_id uuid, p_enabled boolean, p_text text, p_promo text
) returns jsonb language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  g v4.birthday_greeting;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if not exists (select 1 from v4.shops where bot_id = p_bot_id) then
    raise exception using errcode = 'P0001', message = 'v4:shop_not_found';
  end if;
  if length(btrim(coalesce(p_text, ''))) not between 1 and 2000
     or length(coalesce(p_promo, '')) > 40 then
    raise exception using errcode = 'P0001', message = 'v4:birthday_bad';
  end if;
  insert into v4.birthday_greeting (bot_id, enabled, text, promo)
    values (p_bot_id, coalesce(p_enabled, false), btrim(p_text), upper(btrim(coalesce(p_promo, ''))))
  on conflict (bot_id) do update set enabled = excluded.enabled, text = excluded.text,
    promo = excluded.promo, updated_at = now()
  returning * into g;
  return to_jsonb(g) - 'bot_id';
end $$;

create or replace function v4.birthday_greeting_settings(p_bot_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select to_jsonb(g) - 'bot_id' from v4.birthday_greeting g where g.bot_id = p_bot_id
$$;

-- День рождения покупателя: «MM-DD» или null (стереть). Неверный день — отказ.
create or replace function v4.set_buyer_birthday(p_bot_id uuid, p_buyer_id uuid, p_day text)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  d text := nullif(btrim(coalesce(p_day, '')), '');
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if d is not null and d !~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' then
    raise exception using errcode = 'P0001', message = 'v4:birthday_bad';
  end if;
  if d is not null then
    begin
      -- 2000 — високосный: 29 февраля допустимо, 30 февраля и 31 апреля — нет.
      perform make_date(2000, split_part(d, '-', 1)::integer, split_part(d, '-', 2)::integer);
    exception when others then
      raise exception using errcode = 'P0001', message = 'v4:birthday_bad';
    end;
  end if;
  update v4.buyers set birthday = d where id = p_buyer_id and bot_id = p_bot_id;
  return found;
end $$;

-- Дни рождения страницы покупателей панели (как blocked_buyers): id → «MM-DD».
create or replace function v4.buyer_birthdays(p_bot_id uuid, p_buyer_ids uuid[])
returns table (buyer_id uuid, birthday text)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select b.id, b.birthday from v4.buyers b
  where b.bot_id = p_bot_id and b.id = any (p_buyer_ids) and b.birthday is not null
$$;

create or replace function v4.queue_birthdays(p_bot_id uuid, p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  s v4.shops;
  g v4.birthday_greeting;
  local timestamp;
  y integer;
  md text;
  days text[];
  r record;
  n integer := 0;
  body text;
begin
  select * into g from v4.birthday_greeting where bot_id = p_bot_id;
  if g.bot_id is null or not g.enabled then return 0; end if;
  select * into s from v4.shops where bot_id = p_bot_id;
  if s.bot_id is null then return 0; end if;
  local := p_now at time zone s.timezone;
  if extract(hour from local) < 10 or extract(hour from local) >= 20 then return 0; end if;
  y := extract(year from local)::integer;
  md := to_char(local, 'MM-DD');
  days := array[md];
  -- 28 февраля невисокосного года поздравляем и родившихся 29-го (как birthdayToday v3).
  if md = '02-28' and not ((y % 4 = 0 and y % 100 <> 0) or y % 400 = 0) then
    days := days || '02-29'::text;
  end if;
  for r in
    select b.id, b.name from v4.buyers b
    where b.bot_id = p_bot_id and b.birthday = any (days)
      and v4.buyer_block(p_bot_id, b.id) is null
      and not exists (select 1 from v4.notifications x where x.bot_id = p_bot_id
                        and x.dedupe_key = 'birthday:' || b.id::text || ':' || y::text)
    order by b.created_at, b.id
  loop
    exit when n >= 50;
    -- Без имени «{name}, …» не начинается с запятой (в v3 оставалась).
    body := btrim(regexp_replace(regexp_replace(
      replace(replace(g.text, '{name}', coalesce(btrim(r.name), '')), '{promo}', g.promo),
      '\s+,', ',', 'g'), '^[\s,]+', ''));
    continue when body = '';
    if v4.notify(p_bot_id, 'buyer', 'now', 'birthday', 'birthday:' || r.id::text || ':' || y::text,
         null, null, jsonb_build_object('buyer_id', r.id, 'text', body, 'year', y)) then
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- Перенос из v3 (bot_users.state.birthday): покупатель по каналу и id, уже заданный день
-- не перезаписывается. Нет покупателя или день неверный — false (в отчёт переноса).
create or replace function v4.carry_birthday(p_bot_id uuid, p_channel text, p_external_id text, p_day text)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  b uuid;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if p_day is null or p_day !~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' then return false; end if;
  select buyer_id into b from v4.buyer_channels
    where bot_id = p_bot_id and channel = p_channel and external_id = p_external_id;
  if b is null then return false; end if;
  update v4.buyers set birthday = p_day where id = b and bot_id = p_bot_id and birthday is null;
  return found;
end $$;

revoke all on function v4.set_birthday_greeting(uuid, boolean, text, text) from public, anon, authenticated;
revoke all on function v4.birthday_greeting_settings(uuid) from public, anon, authenticated;
revoke all on function v4.set_buyer_birthday(uuid, uuid, text) from public, anon, authenticated;
revoke all on function v4.buyer_birthdays(uuid, uuid[]) from public, anon, authenticated;
revoke all on function v4.queue_birthdays(uuid, timestamptz) from public, anon, authenticated;
grant execute on function v4.set_birthday_greeting(uuid, boolean, text, text) to service_role, tenant_bot;
grant execute on function v4.birthday_greeting_settings(uuid) to service_role, tenant_bot;
grant execute on function v4.set_buyer_birthday(uuid, uuid, text) to service_role, tenant_bot;
grant execute on function v4.buyer_birthdays(uuid, uuid[]) to service_role, tenant_bot;
grant execute on function v4.queue_birthdays(uuid, timestamptz) to service_role;
revoke all on function v4.carry_birthday(uuid, text, text, text) from public, anon, authenticated;
grant execute on function v4.carry_birthday(uuid, text, text, text) to service_role, tenant_bot;

select v4.bump_schema(143);

-- Проверка (должно вернуть 143 и 6):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'v4' and p.proname in ('set_birthday_greeting', 'birthday_greeting_settings',
--     'set_buyer_birthday', 'buyer_birthdays', 'queue_birthdays', 'carry_birthday');
