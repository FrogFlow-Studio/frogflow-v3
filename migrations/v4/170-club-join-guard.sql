-- Защита закрытого чата клуба от входа по чужой ссылке (как core/vip/join-guard в
-- v3, план 14.12, шаг 5). Ссылка в чат одноразовая (068), но по ней может войти
-- любой, кому её переслали, — и сам ученик тогда уже не войдёт. Telegram
-- присылает боту-админу chat_member со ссылкой, по которой вошли:
-- club_join_check решает, впустить или исключить; club_join_kicked после
-- исключения ставит продавцу уведомление (одно на ссылку и человека).
-- Вход не по нашей ссылке (добавил админ, своя ссылка продавца) не трогаем.
-- Схема только v4.

-- Ссылку узнаём по имени «access <8 знаков id доступа>» (club-chat.ts): саму
-- ссылку Telegram другому админу (второму боту) показывает с «…» вместо хвоста.
-- Итог: {verdict: ignore | allow | kick, access_id}. Совпало не ровно одно
-- приглашение — ignore: по неоднозначности никого не исключаем.
create or replace function v4.club_join_check(
  p_bot_id uuid, p_chat_id text, p_access_prefix text, p_tg_user text,
  p_now timestamptz default now()
) returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  with c as (
    select cm.access_id, a.buyer_id, a.product_id
    from v4.club_members cm
    join v4.access a on a.id = cm.access_id and a.bot_id = cm.bot_id
    where cm.bot_id = p_bot_id and cm.chat_id = p_chat_id
      and coalesce(p_access_prefix, '') ~ '^[0-9a-f]{8}$'
      and cm.access_id::text like p_access_prefix || '%'
  ),
  m as (select * from c where (select count(*) from c) = 1)
  select case
    when not exists (select 1 from m) then jsonb_build_object('verdict', 'ignore')
    -- Свой Telegram у владельца ссылки (у ученика их может быть несколько).
    when exists (select 1 from m join v4.buyer_channels bc
                   on bc.bot_id = p_bot_id and bc.buyer_id = m.buyer_id
                  where bc.channel = 'telegram' and bc.external_id = p_tg_user)
      then (select jsonb_build_object('verdict', 'allow', 'access_id', m.access_id) from m)
    -- Вошёл по чужой ссылке, но у него свой живой доступ к этому клубу — не трогаем.
    when exists (select 1 from m, v4.buyer_channels bc
                   join v4.access n on n.bot_id = bc.bot_id and n.buyer_id = bc.buyer_id
                  where bc.bot_id = p_bot_id and bc.channel = 'telegram'
                    and bc.external_id = p_tg_user
                    and n.status = 'active' and n.kind = 'club'
                    and (n.ends_at is null or n.ends_at > p_now)
                    and v4.club_root(n.product_id) = v4.club_root(m.product_id))
      then (select jsonb_build_object('verdict', 'allow', 'access_id', m.access_id) from m)
    else (select jsonb_build_object('verdict', 'kick', 'access_id', m.access_id) from m)
  end
$$;

-- Продавцу: «по ссылке ученика вошёл другой, его исключили». Одно на ссылку и человека.
create or replace function v4.club_join_kicked(
  p_bot_id uuid, p_access_id uuid, p_tg_user text, p_who text, p_kicked boolean
) returns boolean language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  m record;
begin
  select coalesce(root.title, p.title) as title, nullif(btrim(b.name), '') as owner
    into m
  from v4.access a
  join v4.products p on p.id = a.product_id
  left join v4.products root on root.id = v4.club_root(a.product_id)
  left join v4.buyers b on b.bot_id = a.bot_id and b.id = a.buyer_id
  where a.bot_id = p_bot_id and a.id = p_access_id;
  if not found then
    return false;
  end if;
  return v4.notify(p_bot_id, 'seller', 'now', 'club_join_kicked',
    'club_join:' || p_access_id::text || ':' || p_tg_user, null, null,
    jsonb_build_object('title', m.title, 'owner', coalesce(m.owner, ''),
                       'who', left(coalesce(p_who, ''), 80), 'kicked', p_kicked));
end $$;

revoke all on function v4.club_join_check(uuid, text, text, text, timestamptz),
  v4.club_join_kicked(uuid, uuid, text, text, boolean)
  from public, anon, authenticated, tenant_bot;
grant execute on function v4.club_join_check(uuid, text, text, text, timestamptz),
  v4.club_join_kicked(uuid, uuid, text, text, boolean)
  to service_role;

select v4.bump_schema(170);

-- Проверка (должно вернуть 170, 2 и {"verdict": "ignore"}):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('club_join_check', 'club_join_kicked');
-- select v4.club_join_check((select bot_id from v4.shops limit 1), '-1001', 'zzzzzzzz', '1');
