-- v4/049: ядро ИИ-помощника продавца (большой план 2А, 29.11). Помощник — модель
-- без сценариев: сама выбирает действия магазина и доводит дело до конца. Здесь
-- то, что держит его в рамках:
--  * журнал каждого действия (2А.8 п.1): кто попросил, какими словами, какое
--    действие, вход, итог, «было», время, пометка «через помощника»;
--  * память разговора продавца с помощником (2А «а теперь то же для курсов»).
-- Откат одной кнопкой и подтверждения «Да» — следующим шагом поверх журнала
-- (поле before уже пишется). Схема только v4.

-- Расход помощника — отдельной строкой в учёте ИИ.
alter table v4.ai_usage drop constraint if exists ai_usage_purpose_check;
alter table v4.ai_usage add constraint ai_usage_purpose_check
  check (purpose in ('seller', 'comment', 'assistant'));

create table if not exists v4.assistant_log (
  id bigint generated always as identity primary key,
  bot_id uuid not null references v4.shops (bot_id),
  actor text not null check (actor <> '' and length(actor) <= 120),
  channel text not null check (channel in ('telegram', 'panel', 'operator')),
  request text not null check (length(request) <= 4000),
  action text not null check (action ~ '^[a-z_]{2,60}$'),
  input jsonb not null default '{}'::jsonb,
  -- ok — сделано; refused — действие отказало (нет прав, нет такого, бизнес-правило).
  result text not null check (result in ('ok', 'refused')),
  output jsonb not null default '{}'::jsonb,
  before jsonb,
  created_at timestamptz not null default now(),
  undone_at timestamptz
);
create index if not exists assistant_log_bot on v4.assistant_log (bot_id, created_at desc, id desc);

create table if not exists v4.assistant_messages (
  id bigint generated always as identity primary key,
  bot_id uuid not null references v4.shops (bot_id),
  actor text not null check (actor <> '' and length(actor) <= 120),
  role text not null check (role in ('user', 'assistant')),
  text text not null check (length(text) <= 8000),
  created_at timestamptz not null default now()
);
create index if not exists assistant_messages_actor on v4.assistant_messages (bot_id, actor, id desc);

alter table v4.assistant_log enable row level security;
drop policy if exists tenant_isolation on v4.assistant_log;
create policy tenant_isolation on v4.assistant_log for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.assistant_log from public, anon, authenticated, tenant_bot;
grant select, insert on v4.assistant_log to service_role, tenant_bot;
grant update (undone_at) on v4.assistant_log to service_role, tenant_bot;

alter table v4.assistant_messages enable row level security;
drop policy if exists tenant_isolation on v4.assistant_messages;
create policy tenant_isolation on v4.assistant_messages for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.assistant_messages from public, anon, authenticated, tenant_bot;
grant select, insert on v4.assistant_messages to service_role, tenant_bot;

create or replace function v4.assistant_note(
  p_bot_id uuid, p_actor text, p_channel text, p_request text, p_action text,
  p_input jsonb, p_result text, p_output jsonb, p_before jsonb
) returns bigint language sql security invoker set search_path = v4, pg_temp as $$
  insert into v4.assistant_log (bot_id, actor, channel, request, action, input, result, output, before)
  values (p_bot_id, p_actor, p_channel, left(coalesce(p_request, ''), 4000), p_action,
          coalesce(p_input, '{}'::jsonb), p_result, coalesce(p_output, '{}'::jsonb), p_before)
  returning id
$$;

create or replace function v4.assistant_say(
  p_bot_id uuid, p_actor text, p_role text, p_text text
) returns bigint language sql security invoker set search_path = v4, pg_temp as $$
  insert into v4.assistant_messages (bot_id, actor, role, text)
  values (p_bot_id, p_actor, p_role, left(coalesce(p_text, ''), 8000))
  returning id
$$;

-- Последние реплики разговора этого человека с помощником, по порядку.
create or replace function v4.assistant_history(p_bot_id uuid, p_actor text, p_limit integer default 12)
returns table (role text, text text, created_at timestamptz)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select h.role, h.text, h.created_at from (
    select m.role, m.text, m.created_at, m.id from v4.assistant_messages m
    where m.bot_id = p_bot_id and m.actor = p_actor
    order by m.id desc
    limit least(greatest(coalesce(p_limit, 12), 1), 40)
  ) h order by h.id
$$;

-- Сводка «расскажи о магазине»: заказы и деньги за сегодня и 7 дней по дню
-- магазина, ждут оплаты, чеки на проверке, открытые дела, товары в продаже.
create or replace function v4.shop_brief(p_bot_id uuid, p_now timestamptz default now())
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  with s as (select * from v4.shops where bot_id = p_bot_id),
  d as (select (p_now at time zone (select timezone from s))::date as today)
  select jsonb_build_object(
    'currency', (select base_currency from s),
    'timezone', (select timezone from s),
    'today', (select today from d),
    'orders_today', (select count(*) from v4.orders o, d
                     where o.bot_id = p_bot_id and not o.is_test
                       and (o.created_at at time zone (select timezone from s))::date = d.today),
    'orders_7d', (select count(*) from v4.orders o, d
                  where o.bot_id = p_bot_id and not o.is_test
                    and (o.created_at at time zone (select timezone from s))::date > d.today - 7),
    'paid_today', coalesce((select jsonb_object_agg(t.currency, t.amount) from (
        select l.currency, sum(l.amount_minor)::bigint as amount
        from v4.daily_totals l, d
        where l.bot_id = p_bot_id and l.day = d.today and l.kind = 'payment' and l.book = 'sales'
        group by l.currency) t), '{}'::jsonb),
    'paid_7d', coalesce((select jsonb_object_agg(t.currency, t.amount) from (
        select l.currency, sum(l.amount_minor)::bigint as amount
        from v4.daily_totals l, d
        where l.bot_id = p_bot_id and l.day > d.today - 7 and l.kind = 'payment' and l.book = 'sales'
        group by l.currency) t), '{}'::jsonb),
    'unpaid_open', (select count(*) from v4.order_money m join v4.orders o on o.id = m.order_id
                    where o.bot_id = p_bot_id and o.status = 'open' and not o.is_test
                      and m.money_state = 'unpaid'),
    'receipts_waiting', (select count(*) from v4.receipts r
                         where r.bot_id = p_bot_id and r.status = 'waiting'),
    'cases_open', (select count(*) from v4.cases c
                   where c.bot_id = p_bot_id and c.status = 'open'),
    'products_active', (select count(*) from v4.products p
                        where p.bot_id = p_bot_id and p.status = 'active' and p.parent_id is null),
    'buyers_total', (select count(*) from v4.buyers b where b.bot_id = p_bot_id))
  where exists (select 1 from s)
$$;

-- Откат (2А.8 п.2): «Откатить» берёт запись журнала условной записью — undone_at
-- ставит только первый, и только у сделанного действия моложе 7 дней. Второе
-- нажатие и два окна сразу второго отката не сделают. Откат не удался — отметку снимают.
create or replace function v4.assistant_claim_undo(p_bot_id uuid, p_log_id bigint, p_now timestamptz default now())
returns jsonb language sql security invoker set search_path = v4, pg_temp as $$
  with u as (
    update v4.assistant_log set undone_at = p_now
    where bot_id = p_bot_id and id = p_log_id and undone_at is null and result = 'ok'
      and created_at > p_now - interval '7 days'
    returning action, input, output, before)
  select to_jsonb(u) from u
$$;

create or replace function v4.assistant_unclaim_undo(p_bot_id uuid, p_log_id bigint)
returns boolean language sql security invoker set search_path = v4, pg_temp as $$
  with u as (update v4.assistant_log set undone_at = null
             where bot_id = p_bot_id and id = p_log_id returning 1)
  select exists (select 1 from u)
$$;

-- Последние действия помощника в магазине за 7 дней (для «что ты сделал» и отката).
create or replace function v4.assistant_recent(p_bot_id uuid, p_limit integer default 10, p_now timestamptz default now())
returns table (id bigint, actor text, action text, input jsonb, result text, created_at timestamptz, undone_at timestamptz)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select l.id, l.actor, l.action, l.input, l.result, l.created_at, l.undone_at
  from v4.assistant_log l
  where l.bot_id = p_bot_id and l.created_at > p_now - interval '7 days'
  order by l.created_at desc, l.id desc
  limit least(greatest(coalesce(p_limit, 10), 1), 50)
$$;

revoke all on function
  v4.assistant_note(uuid, text, text, text, text, jsonb, text, jsonb, jsonb),
  v4.assistant_say(uuid, text, text, text),
  v4.assistant_history(uuid, text, integer),
  v4.shop_brief(uuid, timestamptz),
  v4.assistant_claim_undo(uuid, bigint, timestamptz),
  v4.assistant_unclaim_undo(uuid, bigint),
  v4.assistant_recent(uuid, integer, timestamptz)
  from public, anon, authenticated;
grant execute on function
  v4.assistant_note(uuid, text, text, text, text, jsonb, text, jsonb, jsonb),
  v4.assistant_say(uuid, text, text, text),
  v4.assistant_history(uuid, text, integer),
  v4.shop_brief(uuid, timestamptz),
  v4.assistant_claim_undo(uuid, bigint, timestamptz),
  v4.assistant_unclaim_undo(uuid, bigint),
  v4.assistant_recent(uuid, integer, timestamptz)
  to service_role, tenant_bot;

-- Проверка (должна вернуть 7 и 2):
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('assistant_note', 'assistant_say', 'assistant_history', 'shop_brief',
--    'assistant_claim_undo', 'assistant_unclaim_undo', 'assistant_recent');
-- select count(*) from information_schema.tables where table_schema = 'v4'
--  and table_name in ('assistant_log', 'assistant_messages');
