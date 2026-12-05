-- Четверг 10 декабря: утренняя сводка оператору один раз в день.
-- Схема только v4. Файлы 001–075 не меняются. Покупателю эта таблица не видна.

create table if not exists v4.operator_digests (
  day date primary key,
  claimed_at timestamptz not null default now()
);
revoke all on v4.operator_digests from public, anon, authenticated, tenant_bot;
grant select, insert on v4.operator_digests to service_role;

create or replace function v4.claim_operator_digest(p_day date)
returns boolean language plpgsql security invoker set search_path = v4, pg_temp as $$
declare won boolean;
begin
  if p_day is null then return false; end if;
  insert into v4.operator_digests (day) values (p_day)
  on conflict do nothing;
  get diagnostics won = row_count;
  return won;
end $$;

revoke all on function v4.claim_operator_digest(date) from public, anon, authenticated, tenant_bot;
grant execute on function v4.claim_operator_digest(date) to service_role;

-- Проверка (должна вернуть 1):
-- select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
--  where n.nspname = 'v4' and c.relname = 'operator_digests';
