-- 120: срок хранения очередей v4 (этап 8, пара крона v3 `retention`).
-- Каждое входящее Telegram/Instagram/WhatsApp — задание telegram_in/zernio_in
-- в v4.jobs и заявка в v4.inbound_claims; без чистки они растут без конца.
-- Удаляем только отработанное старше 14 дней: Telegram повторяет апдейт сутки,
-- добор ящика Zernio смотрит 15 минут назад (MAX_AGE_MS), так что ключ
-- «один раз» за 14 дней уже никто не предъявит. Прочие задания (выдача,
-- уведомления, карточки) и v4.notifications не трогаем: их ключи — «один раз»
-- для денег и сообщений. Порция за вызов ограничена: остаток — следующий запуск.

create or replace function v4.prune_queues(
  p_now timestamptz default now(), p_limit integer default 5000
) returns jsonb language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  lim integer := greatest(1, least(coalesce(p_limit, 5000), 50000));
  edge timestamptz := p_now - interval '14 days';
  j integer;
  c integer;
begin
  with d as (
    delete from v4.jobs where id in (
      select id from v4.jobs
       where kind in ('telegram_in', 'zernio_in') and status = 'done'
         and coalesce(done_at, created_at) < edge
       order by id limit lim)
    returning 1)
  select count(*) into j from d;
  with d as (
    delete from v4.inbound_claims where ctid in (
      select ctid from v4.inbound_claims where created_at < edge limit lim)
    returning 1)
  select count(*) into c from d;
  return jsonb_build_object('jobs', j, 'claims', c, 'done', j < lim and c < lim);
end $$;

revoke all on function v4.prune_queues(timestamptz, integer) from public, anon, authenticated;
grant execute on function v4.prune_queues(timestamptz, integer) to service_role;

select v4.bump_schema(120);

-- Проверка (должно вернуть 120 и 1):
-- select v4.schema_version();
-- select count(*) from pg_proc where proname = 'prune_queues';
