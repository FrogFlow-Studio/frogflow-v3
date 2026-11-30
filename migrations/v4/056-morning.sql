-- Утренняя сводка продавцу (план, неделя 2 «Чт», идея 1): раз в день, после 9:00
-- по часовому поясу магазина (shops.timezone), одно сообщение — что было вчера и
-- что ждёт сейчас. «Один раз» держит база: claim_morning вставляет (магазин, день)
-- до отправки, второй крон того же дня получает null и молчит. Окно 9:00–12:59:
-- крон, пропустивший утро, не шлёт «утреннюю» сводку вечером. Итог отправки —
-- finish_morning (sent / failed / unknown / quiet — вчера и сейчас пусто, не шлём).
-- Только service_role (крон). Схема только v4.
create table if not exists v4.morning_digests (
  bot_id uuid not null,
  day date not null,
  claimed_at timestamptz not null default now(),
  outcome text check (outcome in ('sent', 'failed', 'unknown', 'quiet')),
  primary key (bot_id, day)
);
alter table v4.morning_digests enable row level security;
revoke all on v4.morning_digests from public, anon, authenticated, tenant_bot;
grant select, insert, update on v4.morning_digests to service_role;

create or replace function v4.claim_morning(p_bot_id uuid, p_now timestamptz default now())
returns jsonb language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  tz text;
  local_ts timestamp;
  today date;
  won boolean;
begin
  select s.timezone into tz from v4.shops s where s.bot_id = p_bot_id;
  if tz is null then return null; end if;
  local_ts := p_now at time zone tz;
  if extract(hour from local_ts) < 9 or extract(hour from local_ts) >= 13 then return null; end if;
  today := local_ts::date;
  insert into v4.morning_digests (bot_id, day, claimed_at) values (p_bot_id, today, p_now)
  on conflict do nothing;
  get diagnostics won = row_count;
  if not won then return null; end if;
  return jsonb_build_object(
    'day', today,
    'currency', (select base_currency from v4.shops where bot_id = p_bot_id),
    'orders_yesterday', (select count(*) from v4.orders o
                          where o.bot_id = p_bot_id and not o.is_test
                            and (o.created_at at time zone tz)::date = today - 1),
    'paid_yesterday', coalesce((select jsonb_object_agg(t.currency, t.amount) from (
        select l.currency, sum(l.amount_minor)::bigint as amount
        from v4.daily_totals l
        where l.bot_id = p_bot_id and l.day = today - 1 and l.kind = 'payment' and l.book = 'sales'
        group by l.currency) t), '{}'::jsonb),
    'receipts_waiting', (select count(*) from v4.receipts r
                          where r.bot_id = p_bot_id and r.status = 'waiting'),
    'cases_open', (select count(*) from v4.cases c where c.bot_id = p_bot_id and c.status = 'open'),
    'to_ship', coalesce((v4.orders_page(p_bot_id, 'ship', null, null, null, 1) ->> 'total')::bigint, 0),
    'unpaid_open', (select count(*) from v4.order_money m join v4.orders o on o.id = m.order_id
                     where o.bot_id = p_bot_id and o.status = 'open' and not o.is_test
                       and m.money_state = 'unpaid'));
end
$$;

create or replace function v4.finish_morning(p_bot_id uuid, p_day date, p_outcome text)
returns boolean language sql security invoker set search_path = v4, pg_temp as $$
  with u as (update v4.morning_digests set outcome = p_outcome
             where bot_id = p_bot_id and day = p_day and outcome is null returning 1)
  select exists (select 1 from u)
$$;

revoke all on function v4.claim_morning(uuid, timestamptz), v4.finish_morning(uuid, date, text)
  from public, anon, authenticated, tenant_bot;
grant execute on function v4.claim_morning(uuid, timestamptz), v4.finish_morning(uuid, date, text)
  to service_role;

-- Проверка (должна вернуть 1 и 2):
-- select (select count(*) from information_schema.tables
--          where table_schema = 'v4' and table_name = 'morning_digests') as t,
--        (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--          where n.nspname = 'v4' and p.proname in ('claim_morning', 'finish_morning')) as fns;
