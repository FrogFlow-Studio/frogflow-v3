-- Закрытый чат клуба и потока (план, идея 31; как канал и чат потока в v3,
-- core/courses/channel-seen.server.ts). Выдача доступа к клубу ставила задачи
-- club_invite и club_remove (004), но в v4 их никто не исполнял. Теперь: у клуба —
-- чат (products.club_chat_id), у потока — свой (course_streams.chat_id, важнее
-- чата клуба). club_invite: одноразовая ссылка (member_limit 1, 7 дней) ученику в
-- Telegram; отметка ставится до отправки, «могло дойти» не повторяется.
-- club_remove (отмена или конец доступа): если другого живого доступа к клубу
-- нет — исключение из чата (бан и сразу разбан: вернуться можно по новой
-- ссылке). Схема только v4.

alter table v4.course_streams add column if not exists chat_id text
  check (chat_id is null or chat_id ~ '^(-100[0-9]{5,20}|@[A-Za-z0-9_]{5,32})$');
grant update (chat_id) on v4.course_streams to service_role, tenant_bot;
grant update (club_chat_id) on v4.products to tenant_bot;

create table if not exists v4.club_members (
  access_id uuid primary key references v4.access (id),
  bot_id uuid not null,
  chat_id text not null,
  invite_claimed_at timestamptz not null,
  invite_status text check (invite_status in ('sent', 'unknown', 'failed')),
  invite_link text,
  invited_at timestamptz,
  removed_at timestamptz,
  remove_status text check (remove_status in ('removed', 'failed', 'skipped'))
);

alter table v4.club_members enable row level security;
drop policy if exists tenant_isolation on v4.club_members;
create policy tenant_isolation on v4.club_members for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.club_members from public, anon, authenticated, tenant_bot;
grant select on v4.club_members to tenant_bot;
grant select, insert, update on v4.club_members to service_role;

-- Что нужно задачам чата: доступ, чат (потока, иначе клуба), Telegram ученика.
create or replace function v4.club_chat_plan(p_bot_id uuid, p_access_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object(
    'status', a.status,
    'kind', a.kind,
    'buyer_id', a.buyer_id,
    'title', coalesce(root.title, p.title),
    'language', coalesce(b.language, 'ru'),
    'chat_id', coalesce(
      (select s.chat_id from v4.course_streams s
        where s.bot_id = a.bot_id and s.product_id = a.product_id
          and s.starts_at = v4.course_start(a.id) and s.chat_id is not null
        order by s.id limit 1),
      nullif(root.club_chat_id, ''), nullif(p.club_chat_id, '')),
    'tg_user', (select bc.external_id from v4.buyer_channels bc
                 where bc.bot_id = a.bot_id and bc.buyer_id = a.buyer_id and bc.channel = 'telegram'
                 order by bc.created_at desc, bc.external_id limit 1),
    'invite_claimed_at', m.invite_claimed_at,
    'invite_status', m.invite_status,
    'invite_link', m.invite_link,
    'member_chat', m.chat_id,
    'removed', m.removed_at is not null,
    -- Продление новым заказом: ученик уже в чате по прошлому доступу — второй ссылки не надо.
    'in_chat', exists (
      select 1 from v4.club_members m2 join v4.access n on n.id = m2.access_id
      where m2.bot_id = a.bot_id and n.buyer_id = a.buyer_id and n.id <> a.id
        and v4.club_root(n.product_id) = v4.club_root(a.product_id)
        and m2.removed_at is null and m2.invite_status in ('sent', 'unknown')),
    'other_active', exists (
      select 1 from v4.access n
      where n.bot_id = a.bot_id and n.buyer_id = a.buyer_id and n.id <> a.id
        and n.status = 'active' and n.kind = 'club' and (n.ends_at is null or n.ends_at > now())
        and v4.club_root(n.product_id) = v4.club_root(a.product_id)))
  from v4.access a
  join v4.products p on p.id = a.product_id
  left join v4.products root on root.id = v4.club_root(a.product_id)
  left join v4.buyers b on b.bot_id = a.bot_id and b.id = a.buyer_id
  left join v4.club_members m on m.access_id = a.id
  where a.bot_id = p_bot_id and a.id = p_access_id
$$;

-- Отметка «приглашаем» до отправки: true — выиграли, шлём мы.
create or replace function v4.claim_club_invite(
  p_bot_id uuid, p_access_id uuid, p_chat_id text, p_now timestamptz default now()
) returns boolean language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  wrote integer;
begin
  insert into v4.club_members (access_id, bot_id, chat_id, invite_claimed_at)
  select a.id, a.bot_id, p_chat_id, p_now from v4.access a
  where a.bot_id = p_bot_id and a.id = p_access_id and a.status = 'active'
  on conflict (access_id) do nothing;
  get diagnostics wrote = row_count;
  return wrote = 1;
end $$;

create or replace function v4.club_invite_result(
  p_bot_id uuid, p_access_id uuid, p_status text, p_link text, p_now timestamptz default now()
) returns boolean language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  update v4.club_members set invite_status = p_status, invite_link = p_link, invited_at = p_now
  where bot_id = p_bot_id and access_id = p_access_id and invite_status is null;
  return found;
end $$;

create or replace function v4.club_remove_result(
  p_bot_id uuid, p_access_id uuid, p_status text, p_now timestamptz default now()
) returns boolean language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  update v4.club_members set remove_status = p_status, removed_at = p_now
  where bot_id = p_bot_id and access_id = p_access_id and removed_at is null;
  return found;
end $$;

-- Чат клуба (товар-клуб) и чат потока. Пусто — убрать. Итог: ok, no_product / no_stream, bad_chat.
create or replace function v4.set_club_chat(
  p_bot_id uuid, p_product_id uuid, p_chat_id text, p_by text
) returns text language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  c text := nullif(btrim(coalesce(p_chat_id, '')), '');
begin
  if coalesce(length(btrim(p_by)), 0) = 0 then
    raise exception using errcode = 'P0001', message = 'v4:reason_required';
  end if;
  if c is not null and c !~ '^(-100[0-9]{5,20}|@[A-Za-z0-9_]{5,32})$' then return 'bad_chat'; end if;
  update v4.products set club_chat_id = c
  where bot_id = p_bot_id and id = p_product_id and kind = 'club';
  if not found then return 'no_product'; end if;
  return 'ok';
end $$;

create or replace function v4.set_stream_chat(
  p_bot_id uuid, p_stream_id uuid, p_chat_id text, p_by text
) returns text language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  c text := nullif(btrim(coalesce(p_chat_id, '')), '');
begin
  if coalesce(length(btrim(p_by)), 0) = 0 then
    raise exception using errcode = 'P0001', message = 'v4:reason_required';
  end if;
  if c is not null and c !~ '^(-100[0-9]{5,20}|@[A-Za-z0-9_]{5,32})$' then return 'bad_chat'; end if;
  update v4.course_streams set chat_id = c where bot_id = p_bot_id and id = p_stream_id;
  if not found then return 'no_stream'; end if;
  return 'ok';
end $$;

-- Потоки курса для панели: с чатом потока.
drop function if exists v4.list_streams(uuid, uuid);
create or replace function v4.list_streams(p_bot_id uuid, p_product_id uuid)
returns table (id uuid, title text, starts_at timestamptz, enroll_until timestamptz, students integer,
               chat_id text)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select s.id, s.title, s.starts_at, s.enroll_until,
    (select count(*)::integer from v4.access a
      where a.bot_id = s.bot_id and a.product_id = s.product_id and a.status = 'active'
        and v4.course_start(a.id) = s.starts_at),
    s.chat_id
  from v4.course_streams s
  where s.bot_id = p_bot_id and s.product_id = p_product_id
  order by s.starts_at, s.id
$$;

-- Чат клуба товара (для панели).
create or replace function v4.club_chat_of(p_bot_id uuid, p_product_id uuid)
returns text language sql stable security invoker set search_path = v4, pg_temp as $$
  select club_chat_id from v4.products where bot_id = p_bot_id and id = p_product_id
$$;

revoke all on function v4.club_chat_plan(uuid, uuid), v4.claim_club_invite(uuid, uuid, text, timestamptz),
  v4.club_invite_result(uuid, uuid, text, text, timestamptz),
  v4.club_remove_result(uuid, uuid, text, timestamptz)
  from public, anon, authenticated, tenant_bot;
grant execute on function v4.club_chat_plan(uuid, uuid), v4.claim_club_invite(uuid, uuid, text, timestamptz),
  v4.club_invite_result(uuid, uuid, text, text, timestamptz),
  v4.club_remove_result(uuid, uuid, text, timestamptz)
  to service_role;
revoke all on function v4.set_club_chat(uuid, uuid, text, text), v4.set_stream_chat(uuid, uuid, text, text),
  v4.list_streams(uuid, uuid), v4.club_chat_of(uuid, uuid)
  from public, anon, authenticated;
grant execute on function v4.set_club_chat(uuid, uuid, text, text), v4.set_stream_chat(uuid, uuid, text, text),
  v4.list_streams(uuid, uuid), v4.club_chat_of(uuid, uuid)
  to service_role, tenant_bot;

-- Проверка (должна вернуть 1, 1 и 8):
-- select (select count(*) from information_schema.columns
--          where table_schema = 'v4' and table_name = 'course_streams' and column_name = 'chat_id') as col,
--        (select count(*) from information_schema.tables
--          where table_schema = 'v4' and table_name = 'club_members') as t,
--        (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--          where n.nspname = 'v4' and p.proname in ('club_chat_plan', 'claim_club_invite', 'club_invite_result',
--            'club_remove_result', 'set_club_chat', 'set_stream_chat', 'list_streams', 'club_chat_of')) as fns;
