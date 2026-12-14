-- Очередь оператора: открытые дела строками, не списком имён видов.
-- Схема только v4. Файлы 001–162 не меняем. Был 155 рядом с 155-web-mail:
-- номер занят, перенесён в 163 (на живую базу не накатывался).

create or replace function v4.open_cases()
returns table (id uuid, bot_id uuid, kind text, created_at timestamptz)
language sql stable security definer set search_path = v4, pg_temp as $$
  select c.id, c.bot_id, c.kind, c.created_at
  from v4.cases c
  where c.status = 'open'
  order by c.created_at, c.id
$$;

revoke all on function v4.open_cases() from public, anon, authenticated, tenant_bot;
grant execute on function v4.open_cases() to service_role;

select v4.bump_schema(163);

-- Проверка (должно вернуть 163 и 1):
-- select v4.schema_version();
-- select count(*) from pg_proc p
--   join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname = 'open_cases';
