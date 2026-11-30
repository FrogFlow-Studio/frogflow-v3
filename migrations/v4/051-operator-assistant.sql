-- v4/051: память разговора оператора с его помощником (2А: помощник пульта).
-- Оператор работает со всеми магазинами, поэтому строки без bot_id и только для
-- сервисной роли: арендатор их не видит. Действия помощника над магазином
-- пишутся в v4.assistant_log этого магазина с каналом 'operator' (049).
-- Схема только v4.

create table if not exists v4.operator_assistant_messages (
  id bigint generated always as identity primary key,
  actor text not null check (actor <> '' and length(actor) <= 120),
  role text not null check (role in ('user', 'assistant')),
  text text not null check (length(text) <= 8000),
  created_at timestamptz not null default now()
);
create index if not exists operator_assistant_messages_actor
  on v4.operator_assistant_messages (actor, id desc);

alter table v4.operator_assistant_messages enable row level security;
revoke all on v4.operator_assistant_messages from public, anon, authenticated, tenant_bot;
grant select, insert on v4.operator_assistant_messages to service_role;

create or replace function v4.operator_assistant_say(p_actor text, p_role text, p_text text)
returns bigint language sql security invoker set search_path = v4, pg_temp as $$
  insert into v4.operator_assistant_messages (actor, role, text)
  values (p_actor, p_role, left(coalesce(p_text, ''), 8000))
  returning id
$$;

create or replace function v4.operator_assistant_history(p_actor text, p_limit integer default 12)
returns table (role text, text text, created_at timestamptz)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select h.role, h.text, h.created_at from (
    select m.role, m.text, m.created_at, m.id from v4.operator_assistant_messages m
    where m.actor = p_actor
    order by m.id desc
    limit least(greatest(coalesce(p_limit, 12), 1), 40)
  ) h order by h.id
$$;

revoke all on function
  v4.operator_assistant_say(text, text, text),
  v4.operator_assistant_history(text, integer)
  from public, anon, authenticated, tenant_bot;
grant execute on function
  v4.operator_assistant_say(text, text, text),
  v4.operator_assistant_history(text, integer)
  to service_role;

-- Проверка (должна вернуть 2 и 1):
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('operator_assistant_say', 'operator_assistant_history');
-- select count(*) from information_schema.tables where table_schema = 'v4' and table_name = 'operator_assistant_messages';
