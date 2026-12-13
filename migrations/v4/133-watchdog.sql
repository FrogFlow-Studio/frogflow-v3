-- v4/133: сторож магазинов v4 (этап 10.1 плана 12.12). Раз в час на каждый
-- магазин v4: проба каталога (бот собирает первый экран без записи) и два
-- сигнала из книги —
--  * покупатели без ответа: последнее сообщение в разговоре — покупателя, старше
--    10 минут и не старше 2 часов, в разговоре нет открытой передачи продавцу и
--    продавец сам не писал 4 часа;
--  * застрявшие уведомления: «в отправке» дольше 15 минут или в очереди дольше 30.
-- Плохо (проба упала, без ответа ≥ 3, застряло ≥ 5) — дело bot_silent оператору,
-- одно в час. Итог пишется в v4.watch_runs (7 дней), страница статуса берёт
-- сводку по всем магазинам без имён. Денежные таблицы не меняются.

insert into v4.case_policies values
  ('bot_silent', 'operator', '1 hour', 'remind', null, null, false, 'now')
on conflict (kind) do nothing;

create table if not exists v4.watch_runs (
  id bigint generated always as identity primary key,
  bot_id uuid not null references v4.shops (bot_id),
  at timestamptz not null default now(),
  ok boolean not null,
  probe_ok boolean not null,
  unanswered integer not null default 0,
  stuck integer not null default 0
);
create index if not exists watch_runs_bot on v4.watch_runs (bot_id, at desc);

alter table v4.watch_runs enable row level security;
drop policy if exists tenant_isolation on v4.watch_runs;
create policy tenant_isolation on v4.watch_runs for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.watch_runs from public, anon, authenticated, tenant_bot;
grant select on v4.watch_runs to service_role, tenant_bot;

-- Пора ли проверять магазин: последний прогон старше 55 минут или его не было.
create or replace function v4.watch_due(p_bot_id uuid, p_now timestamptz default now())
returns boolean language sql stable security invoker set search_path = v4, pg_temp as $$
  select not exists (select 1 from v4.watch_runs
                      where bot_id = p_bot_id and at > p_now - interval '55 minutes')
$$;

-- Сигналы книги (без записи): покупатели без ответа и застрявшие уведомления.
create or replace function v4.watch_signals(p_bot_id uuid, p_now timestamptz default now())
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  with last_msg as (
    select distinct on (m.buyer_id) m.buyer_id, m.author, m.created_at
      from v4.messages m
     where m.bot_id = p_bot_id and m.mode = 'live' and m.buyer_id is not null
       and m.created_at > p_now - interval '2 hours' and m.created_at <= p_now
     order by m.buyer_id, m.created_at desc, m.id desc
  )
  select jsonb_build_object(
    'unanswered', (
      select count(*) from last_msg l
       where l.author = 'buyer' and l.created_at < p_now - interval '10 minutes'
         and not exists (select 1 from v4.cases c where c.bot_id = p_bot_id and c.buyer_id = l.buyer_id
                           and c.kind = 'handoff' and c.status = 'open')
         and not exists (select 1 from v4.messages s where s.bot_id = p_bot_id and s.buyer_id = l.buyer_id
                           and s.author = 'seller' and s.created_at > p_now - interval '4 hours')),
    'stuck', (
      select count(*) from v4.notifications n
       where n.bot_id = p_bot_id
         and ((n.status = 'sending' and n.created_at < p_now - interval '15 minutes')
           or (n.status = 'queued' and n.urgency = 'now' and n.created_at < p_now - interval '30 minutes'))
         and n.created_at > p_now - interval '1 day'))
$$;

-- Записать прогон: сигналы + итог пробы. Плохо — дело bot_silent, одно в час.
create or replace function v4.watch_record(p_bot_id uuid, p_probe_ok boolean,
  p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  sig jsonb := v4.watch_signals(p_bot_id, p_now);
  un integer := (sig ->> 'unanswered')::integer;
  st integer := (sig ->> 'stuck')::integer;
  good boolean := p_probe_ok and un < 3 and st < 5;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  insert into v4.watch_runs (bot_id, at, ok, probe_ok, unanswered, stuck)
  values (p_bot_id, p_now, good, p_probe_ok, un, st);
  delete from v4.watch_runs where bot_id = p_bot_id and at < p_now - interval '7 days';
  if not good then
    perform v4.open_case(p_bot_id, 'bot_silent',
      'watch:' || to_char(p_now at time zone 'UTC', 'YYYY-MM-DD"T"HH24'), 'watchdog', null, null,
      jsonb_build_object('probe_ok', p_probe_ok, 'unanswered', un, 'stuck', st), p_now);
  end if;
  return jsonb_build_object('ok', good, 'probe_ok', p_probe_ok, 'unanswered', un, 'stuck', st);
end $$;

-- Сводка для страницы статуса: только числа, ни магазинов, ни текстов.
create or replace function v4.watch_summary(p_now timestamptz default now())
returns jsonb language sql stable security definer set search_path = v4, pg_temp as $$
  with last_run as (
    select distinct on (bot_id) bot_id, ok, at from v4.watch_runs
     where at > p_now - interval '2 hours'
     order by bot_id, at desc, id desc
  )
  select jsonb_build_object(
    'shops', (select count(*) from last_run),
    'failing', (select count(*) from last_run where not ok),
    'last_fail_at', (select max(at) from v4.watch_runs where not ok and at > p_now - interval '7 days'))
$$;

revoke all on function
  v4.watch_due(uuid, timestamptz),
  v4.watch_signals(uuid, timestamptz),
  v4.watch_record(uuid, boolean, timestamptz),
  v4.watch_summary(timestamptz)
  from public, anon, authenticated;
grant execute on function
  v4.watch_due(uuid, timestamptz),
  v4.watch_signals(uuid, timestamptz),
  v4.watch_record(uuid, boolean, timestamptz),
  v4.watch_summary(timestamptz)
  to service_role;

select v4.bump_schema(133);

-- Проверка (должно вернуть 133 и 1):
-- select v4.schema_version();
-- select count(*) from v4.case_policies where kind = 'bot_silent';
