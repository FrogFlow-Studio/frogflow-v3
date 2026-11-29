-- v4/050: подтверждение «Да» у помощника (2А.8, решение 29.11: вариант А). «Да»
-- нужно только в 4 случаях: деньги наружу, рассылка многим, удаление навсегда,
-- реквизиты оплаты. Модель такое действие не выполняет, а предлагает: строка
-- ждёт ответа того же человека 10 минут. «Да» берёт строку условной записью —
-- два «Да» подряд или из двух окон выполнят действие один раз. Любой другой
-- ответ предложение снимает. Новое предложение заменяет прежнее. Схема только v4.

create table if not exists v4.assistant_pending (
  id bigint generated always as identity primary key,
  bot_id uuid not null references v4.shops (bot_id),
  actor text not null check (actor <> '' and length(actor) <= 120),
  channel text not null check (channel in ('telegram', 'panel', 'operator')),
  request text not null check (length(request) <= 4000),
  action text not null check (action ~ '^[a-z_]{2,60}$'),
  input jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  decided_at timestamptz,
  decision text check (decision in ('yes', 'no', 'replaced')),
  check ((decided_at is null) = (decision is null))
);
create index if not exists assistant_pending_open on v4.assistant_pending (bot_id, actor, id desc)
  where decided_at is null;

alter table v4.assistant_pending enable row level security;
drop policy if exists tenant_isolation on v4.assistant_pending;
create policy tenant_isolation on v4.assistant_pending for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.assistant_pending from public, anon, authenticated, tenant_bot;
grant select, insert on v4.assistant_pending to service_role, tenant_bot;
grant update (decided_at, decision) on v4.assistant_pending to service_role, tenant_bot;

-- Предложить действие: прежние открытые предложения этого человека — «replaced».
create or replace function v4.assistant_propose(
  p_bot_id uuid, p_actor text, p_channel text, p_request text, p_action text, p_input jsonb,
  p_ttl_minutes integer default 10, p_now timestamptz default now()
) returns bigint language sql security invoker set search_path = v4, pg_temp as $$
  with old as (
    update v4.assistant_pending set decided_at = p_now, decision = 'replaced'
    where bot_id = p_bot_id and actor = p_actor and decided_at is null
    returning 1)
  insert into v4.assistant_pending (bot_id, actor, channel, request, action, input, created_at, expires_at)
  select p_bot_id, p_actor, p_channel, left(coalesce(p_request, ''), 4000), p_action,
         coalesce(p_input, '{}'::jsonb), p_now,
         p_now + make_interval(mins => least(greatest(coalesce(p_ttl_minutes, 10), 1), 60))
  from (select count(*) from old) o
  returning id
$$;

-- Решение по последнему открытому живому предложению. Возвращает строку только
-- тому, кто её взял; второе «Да» получает null.
create or replace function v4.assistant_decide(
  p_bot_id uuid, p_actor text, p_yes boolean, p_now timestamptz default now()
) returns jsonb language sql security invoker set search_path = v4, pg_temp as $$
  with u as (
    update v4.assistant_pending set decided_at = p_now,
      decision = case when p_yes then 'yes' else 'no' end
    where id = (select id from v4.assistant_pending
                where bot_id = p_bot_id and actor = p_actor and decided_at is null
                  and expires_at > p_now
                order by id desc limit 1)
      and decided_at is null
    returning id, channel, request, action, input, decision)
  select to_jsonb(u) from u
$$;

-- Доступы ученика (для «продли Айгерим клуб до…»): номер, товар, вид, статус, срок.
create or replace function v4.student_accesses(p_bot_id uuid, p_buyer_id uuid)
returns table (id uuid, product_id uuid, product text, kind text, status text, ends_at timestamptz)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select a.id, a.product_id, p.title, a.kind, a.status, a.ends_at
  from v4.access a join v4.products p on p.bot_id = a.bot_id and p.id = a.product_id
  where a.bot_id = p_bot_id and a.buyer_id = p_buyer_id
  order by a.created_at desc, a.id
$$;

revoke all on function
  v4.student_accesses(uuid, uuid),
  v4.assistant_propose(uuid, text, text, text, text, jsonb, integer, timestamptz),
  v4.assistant_decide(uuid, text, boolean, timestamptz)
  from public, anon, authenticated;
grant execute on function
  v4.student_accesses(uuid, uuid),
  v4.assistant_propose(uuid, text, text, text, text, jsonb, integer, timestamptz),
  v4.assistant_decide(uuid, text, boolean, timestamptz)
  to service_role, tenant_bot;

-- Проверка (должна вернуть 3 и 1):
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('assistant_propose', 'assistant_decide', 'student_accesses');
-- select count(*) from information_schema.tables where table_schema = 'v4' and table_name = 'assistant_pending';
