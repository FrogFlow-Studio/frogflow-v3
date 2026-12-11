-- Версия схемы v4 (разбор 06.12, 3.8). Код знает, какой номер миграции ему нужен
-- (V4_SCHEMA в src/v4/core/db.ts), и сверяет его с базой перед первым вызовом:
-- частично применённая схема даёт «v4 не подключена» (503), а не 500 посреди хода.
-- Каждая следующая миграция заканчивается строкой `select v4.bump_schema(<номер>);`
-- (это проверяет тест src/v4/core/schema-version.test.ts). Строки магазинов не меняются.

create table if not exists v4.schema_version (
  id boolean primary key default true check (id),
  version int not null,
  updated_at timestamptz not null default now()
);

create or replace function v4.bump_schema(p_version int)
returns int language sql as $$
  insert into v4.schema_version as s (id, version) values (true, p_version)
  on conflict (id) do update
    set version = greatest(s.version, excluded.version), updated_at = now()
  returning version
$$;

create or replace function v4.schema_version()
returns int language sql stable as $$
  select coalesce((select version from v4.schema_version where id), 0)
$$;

revoke all on table v4.schema_version from public, anon, authenticated;
grant select on v4.schema_version to service_role, tenant_bot;
grant insert, update on v4.schema_version to service_role;
revoke all on function v4.bump_schema(int), v4.schema_version() from public, anon, authenticated;
grant execute on function v4.schema_version() to service_role, tenant_bot;
grant execute on function v4.bump_schema(int) to service_role;

select v4.bump_schema(86);

-- Проверка (должно вернуть 86):
-- select v4.schema_version();
