-- Поиск покупателя по каналу, без создания новой строки.
-- Схема только v4. Файлы 001–037 не меняем.

create or replace function v4.find_buyer(p_bot_id uuid, p_channel text, p_external_id text)
returns uuid
language sql stable security invoker set search_path = v4, pg_temp as $$
  select c.buyer_id from v4.buyer_channels c
   where c.bot_id = p_bot_id and c.channel = p_channel and c.external_id = p_external_id
$$;

revoke all on function v4.find_buyer(uuid, text, text) from public, anon, authenticated;
grant execute on function v4.find_buyer(uuid, text, text) to service_role, tenant_bot;

-- Проверка (должна вернуть функцию):
-- select count(*) from pg_proc p
--   join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname = 'find_buyer';
