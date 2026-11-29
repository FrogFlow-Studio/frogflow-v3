-- Пауза воронки: крон забирает подошедшие задания и шлёт карточку один раз.
-- Схема только v4. Файлы 001–036 не меняем.

create or replace function v4.claim_funnel_waits(p_bot_ids uuid[], p_now timestamptz default now())
returns table (bot_id uuid, payload jsonb)
language plpgsql security definer set search_path = v4, pg_temp as $$
begin
  if v4.current_bot_id() is not null then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  return query
  update v4.jobs j
     set status = 'done', done_at = p_now
   where j.id in (
     select q.id from v4.jobs q
      where q.kind = 'funnel_wait' and q.status = 'queued' and q.run_at <= p_now
        and q.bot_id = any(p_bot_ids)
      for update skip locked)
  returning j.bot_id, j.payload;
end $$;

create or replace function v4.open_case_kinds()
returns table (kind text)
language sql stable security definer set search_path = v4, pg_temp as $$
  select distinct c.kind from v4.cases c where c.status = 'open' order by c.kind
$$;

revoke all on function v4.claim_funnel_waits(uuid[], timestamptz), v4.open_case_kinds()
  from public, anon, authenticated, tenant_bot;
grant execute on function v4.claim_funnel_waits(uuid[], timestamptz), v4.open_case_kinds()
  to service_role;

-- Проверка (должна вернуть обе функции):
-- select count(*) from pg_proc p
--   join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('claim_funnel_waits', 'open_case_kinds');
