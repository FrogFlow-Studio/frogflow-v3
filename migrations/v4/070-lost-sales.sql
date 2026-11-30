-- «Почему не купили» (план, идея 27). Раз в неделю ИИ читает разговоры, после
-- которых не было оплаты, и пишет до трёх причин с тем, что поправить. Разговоры
-- для модели — без имён и телефонов: только кто говорил и текст. Отчёт недели
-- один: запись «разбираем» ставится до вызова модели, второй клик деньги не
-- тратит; сбой — запись снимается. Схема только v4.

create table if not exists v4.lost_reports (
  bot_id uuid not null references v4.shops (bot_id),
  week_start date not null,
  status text not null default 'pending' check (status in ('pending', 'done')),
  lang text check (lang in ('ru', 'kk', 'en', 'uz')),
  talks integer not null default 0 check (talks >= 0),
  reasons jsonb not null default '[]'::jsonb check (jsonb_typeof(reasons) = 'array'),
  cost_micro_usd bigint not null default 0 check (cost_micro_usd >= 0),
  created_by text not null check (created_by <> ''),
  created_at timestamptz not null default now(),
  done_at timestamptz,
  primary key (bot_id, week_start)
);

alter table v4.lost_reports enable row level security;
drop policy if exists tenant_isolation on v4.lost_reports;
create policy tenant_isolation on v4.lost_reports for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.lost_reports from public, anon, authenticated;
grant select, insert, update, delete on v4.lost_reports to service_role, tenant_bot;

-- Разговоры без оплаты: покупатель писал в окне, оплаченного заказа с начала окна нет.
-- Свежие первыми; у каждого — последние 12 сообщений по 300 знаков. total — сколько всего.
create or replace function v4.lost_talks(
  p_bot_id uuid, p_since timestamptz, p_until timestamptz, p_limit integer default 30
) returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  with lost as (
    select m.buyer_id, max(m.created_at) as last_at
    from v4.messages m
    where m.bot_id = p_bot_id and m.mode = 'live' and m.direction = 'in'
      and m.created_at >= p_since and m.created_at < p_until
      and not exists (
        select 1 from v4.orders o
        where o.bot_id = p_bot_id and o.buyer_id = m.buyer_id and o.created_at >= p_since
          and v4.order_paid_minor(o.id, o.currency) > 0)
    group by m.buyer_id
  ),
  picked as (
    select * from lost order by last_at desc, buyer_id
    limit least(greatest(coalesce(p_limit, 30), 1), 50)
  )
  select jsonb_build_object(
    'total', (select count(*) from lost),
    'talks', coalesce((
      select jsonb_agg(jsonb_build_object(
          'messages', (
            select coalesce(jsonb_agg(jsonb_build_object('from', x.author, 'text', left(x.text, 300))
                                      order by x.created_at, x.id), '[]'::jsonb)
            from (
              select mm.author, mm.text, mm.created_at, mm.id from v4.messages mm
              where mm.bot_id = p_bot_id and mm.buyer_id = p.buyer_id and mm.mode = 'live'
                and mm.created_at < p_until and mm.text <> ''
              order by mm.created_at desc, mm.id desc limit 12
            ) x))
        order by p.last_at desc, p.buyer_id)
      from picked p), '[]'::jsonb))
$$;

-- Отметка «разбираем неделю» до вызова модели. Зависшая больше 5 минут — снова наша.
create or replace function v4.claim_lost_report(
  p_bot_id uuid, p_week_start date, p_by text, p_now timestamptz default now()
) returns boolean language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  wrote integer;
begin
  insert into v4.lost_reports (bot_id, week_start, created_by, created_at)
  values (p_bot_id, p_week_start, p_by, p_now)
  on conflict (bot_id, week_start) do update set created_by = excluded.created_by, created_at = excluded.created_at
  where v4.lost_reports.status = 'pending' and v4.lost_reports.created_at < p_now - interval '5 minutes';
  get diagnostics wrote = row_count;
  return wrote = 1;
end $$;

create or replace function v4.finish_lost_report(
  p_bot_id uuid, p_week_start date, p_lang text, p_talks integer, p_reasons jsonb, p_cost bigint,
  p_now timestamptz default now()
) returns boolean language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  update v4.lost_reports
  set status = 'done', lang = p_lang, talks = p_talks, reasons = p_reasons,
      cost_micro_usd = greatest(coalesce(p_cost, 0), 0), done_at = p_now
  where bot_id = p_bot_id and week_start = p_week_start and status = 'pending';
  return found;
end $$;

create or replace function v4.drop_lost_report(p_bot_id uuid, p_week_start date)
returns boolean language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  delete from v4.lost_reports where bot_id = p_bot_id and week_start = p_week_start and status = 'pending';
  return found;
end $$;

-- Последний готовый отчёт (или null).
create or replace function v4.lost_report_last(p_bot_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object('week_start', r.week_start, 'lang', r.lang, 'talks', r.talks,
    'reasons', r.reasons, 'done_at', r.done_at)
  from v4.lost_reports r
  where r.bot_id = p_bot_id and r.status = 'done'
  order by r.week_start desc
  limit 1
$$;

revoke all on function v4.lost_talks(uuid, timestamptz, timestamptz, integer),
  v4.claim_lost_report(uuid, date, text, timestamptz),
  v4.finish_lost_report(uuid, date, text, integer, jsonb, bigint, timestamptz),
  v4.drop_lost_report(uuid, date), v4.lost_report_last(uuid)
  from public, anon, authenticated;
grant execute on function v4.lost_talks(uuid, timestamptz, timestamptz, integer),
  v4.claim_lost_report(uuid, date, text, timestamptz),
  v4.finish_lost_report(uuid, date, text, integer, jsonb, bigint, timestamptz),
  v4.drop_lost_report(uuid, date), v4.lost_report_last(uuid)
  to service_role, tenant_bot;

-- Проверка (должна вернуть 1 и 5):
-- select (select count(*) from information_schema.tables
--          where table_schema = 'v4' and table_name = 'lost_reports') as t,
--        (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--          where n.nspname = 'v4' and p.proname in ('lost_talks', 'claim_lost_report',
--            'finish_lost_report', 'drop_lost_report', 'lost_report_last')) as fns;
