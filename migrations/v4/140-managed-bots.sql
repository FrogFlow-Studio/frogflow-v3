-- 140: бот магазина без BotFather (Telegram Managed Bots, Bot API 9.6, этап 10.9).
-- Продавец v4 жмёт «Создать бота» — заявка: имя бота, которое мы предложили, и
-- его Telegram, если известен. Telegram присылает бот-создателю платформы
-- managed_bot {user, bot}; заявку берёт условная запись (одна, свежая, тот же
-- создатель) — второй такой же апдейт её не найдёт. Сбой после взятия
-- возвращает заявку, Telegram повторит апдейт.

create table if not exists v4.managed_bot_claims (
  bot_id uuid primary key references v4.shops (bot_id),
  username text not null check (username ~ '^[a-z][a-z0-9_]{3,30}bot$'),
  owner_tg bigint,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '1 hour',
  taken_at timestamptz,
  managed_tg bigint
);
create unique index if not exists managed_bot_claims_open
  on v4.managed_bot_claims (username) where taken_at is null;
alter table v4.managed_bot_claims enable row level security;
drop policy if exists tenant_isolation on v4.managed_bot_claims;
create policy tenant_isolation on v4.managed_bot_claims for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());

-- Заявка магазина (повтор — свежая заявка вместо прежней).
create or replace function v4.claim_managed_bot(p_bot_id uuid, p_username text, p_owner_tg bigint)
returns void language plpgsql security definer set search_path = v4, pg_temp as $$
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if not exists (select 1 from v4.shops where bot_id = p_bot_id) then
    raise exception using errcode = 'P0001', message = 'v4:shop_not_found';
  end if;
  -- Чужая открытая заявка на то же имя — отказ: имя одно на Telegram.
  if exists (select 1 from v4.managed_bot_claims
              where username = lower(p_username) and taken_at is null
                and expires_at > now() and bot_id <> p_bot_id) then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  delete from v4.managed_bot_claims
   where username = lower(p_username) and taken_at is null and bot_id <> p_bot_id;
  insert into v4.managed_bot_claims (bot_id, username, owner_tg)
  values (p_bot_id, lower(p_username), p_owner_tg)
  on conflict (bot_id) do update
    set username = excluded.username, owner_tg = excluded.owner_tg, created_at = now(),
        expires_at = now() + interval '1 hour', taken_at = null, managed_tg = null;
end $$;

-- Взять заявку по апдейту managed_bot: свежая, не взятая, создатель — владелец
-- (если владелец известен). Возвращает магазин или null.
create or replace function v4.take_managed_bot_claim(
  p_username text, p_creator_tg bigint, p_managed_tg bigint
) returns uuid language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  bid uuid;
begin
  update v4.managed_bot_claims set taken_at = now(), managed_tg = p_managed_tg
   where username = lower(p_username) and taken_at is null and expires_at > now()
     and (owner_tg is null or owner_tg = p_creator_tg)
  returning bot_id into bid;
  return bid;
end $$;

-- Сбой после взятия (токен не пришёл, вебхук не встал): заявку вернуть.
create or replace function v4.release_managed_bot_claim(p_bot_id uuid, p_managed_tg bigint)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
begin
  update v4.managed_bot_claims set taken_at = null, managed_tg = null
   where bot_id = p_bot_id and managed_tg = p_managed_tg and taken_at is not null;
  return found;
end $$;

-- Заявки — только через функции.
revoke all on table v4.managed_bot_claims from public, anon, authenticated, tenant_bot;
grant select on v4.managed_bot_claims to service_role;
revoke all on function
  v4.claim_managed_bot(uuid, text, bigint),
  v4.take_managed_bot_claim(text, bigint, bigint),
  v4.release_managed_bot_claim(uuid, bigint)
  from public, anon, authenticated;
grant execute on function v4.claim_managed_bot(uuid, text, bigint) to service_role, tenant_bot;
grant execute on function
  v4.take_managed_bot_claim(text, bigint, bigint),
  v4.release_managed_bot_claim(uuid, bigint)
  to service_role;

select v4.bump_schema(140);

-- Проверка (должно вернуть 140 и 3):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'v4' and p.proname in
--     ('claim_managed_bot', 'take_managed_bot_claim', 'release_managed_bot_claim');
