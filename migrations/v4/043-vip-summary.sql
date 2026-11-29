-- v4/043: счётчик VIP-группы на экране (перенос #230 из v3). Таблица vip_groups
-- и note_vip_count есть с 024, но их никто не читал и не обновлял. Здесь —
-- сводка для панели: какая группа, сколько в ней людей по последнему подсчёту,
-- когда считали и сколько действующих подписок. Схема только v4.

create or replace function v4.vip_summary(p_bot_id uuid, p_now timestamptz default now())
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  with chat as (
    select coalesce(
      (select g.chat_id from v4.vip_groups g where g.bot_id = p_bot_id),
      (select p.club_chat_id from v4.products p
        where p.bot_id = p_bot_id and p.club_chat_id is not null and p.club_chat_id <> ''
        order by p.created_at, p.id limit 1)
    ) as chat_id
  )
  select case when chat.chat_id is null then null else jsonb_build_object(
    'chat_id', chat.chat_id,
    'member_count', (select g.member_count from v4.vip_groups g
                      where g.bot_id = p_bot_id and g.chat_id = chat.chat_id),
    'counted_at', (select g.counted_at from v4.vip_groups g
                    where g.bot_id = p_bot_id and g.chat_id = chat.chat_id),
    'active', (select count(distinct a.buyer_id)::integer from v4.access a
                join v4.products p on p.id = a.product_id and p.club_chat_id = chat.chat_id
               where a.bot_id = p_bot_id and a.status = 'active' and a.kind = 'club'
                 and (a.ends_at is null or a.ends_at > p_now))
  ) end
  from chat
$$;

grant execute on function v4.vip_summary(uuid, timestamptz) to service_role, tenant_bot;

-- Проверка (должна вернуть 1):
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname = 'vip_summary';
