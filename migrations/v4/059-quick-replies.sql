-- Быстрые ответы продавца (план, неделя 3, идея 3): заготовки текста, которые
-- продавец подставляет в ответ покупателю в «Разговорах» одним выбором. До 50 на
-- магазин, заголовок до 60 знаков, текст до 2000. Удаление — по id своего магазина.
-- Схема только v4.
create table if not exists v4.quick_replies (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null,
  title text not null check (length(btrim(title)) between 1 and 60),
  body text not null check (length(btrim(body)) between 1 and 2000),
  created_by text not null,
  created_at timestamptz not null default now()
);
create index if not exists quick_replies_bot on v4.quick_replies (bot_id, created_at, id);

alter table v4.quick_replies enable row level security;
drop policy if exists tenant_isolation on v4.quick_replies;
create policy tenant_isolation on v4.quick_replies for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.quick_replies from public, anon, authenticated, tenant_bot;
grant select, insert, delete on v4.quick_replies to service_role, tenant_bot;

create or replace function v4.list_quick_replies(p_bot_id uuid)
returns table (id uuid, title text, body text)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select q.id, q.title, q.body from v4.quick_replies q
  where q.bot_id = p_bot_id order by q.created_at, q.id
$$;

-- Добавить: больше 50 — отказ ('full'), иначе id новой заготовки. Два клика с тем же
-- заголовком и текстом — одна запись (вторую не вставляем).
create or replace function v4.add_quick_reply(
  p_bot_id uuid, p_title text, p_body text, p_by text
) returns text language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  nid uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('v4.quick_replies:' || p_bot_id::text, 0));
  select q.id into nid from v4.quick_replies q
   where q.bot_id = p_bot_id and q.title = btrim(p_title) and q.body = btrim(p_body);
  if nid is not null then return nid::text; end if;
  if (select count(*) from v4.quick_replies q where q.bot_id = p_bot_id) >= 50 then
    return 'full';
  end if;
  insert into v4.quick_replies (bot_id, title, body, created_by)
  values (p_bot_id, btrim(p_title), btrim(p_body), p_by)
  returning id into nid;
  return nid::text;
end $$;

create or replace function v4.delete_quick_reply(p_bot_id uuid, p_id uuid)
returns boolean language sql security invoker set search_path = v4, pg_temp as $$
  with d as (delete from v4.quick_replies where bot_id = p_bot_id and id = p_id returning 1)
  select exists (select 1 from d)
$$;

revoke all on function v4.list_quick_replies(uuid), v4.add_quick_reply(uuid, text, text, text),
  v4.delete_quick_reply(uuid, uuid) from public, anon, authenticated;
grant execute on function v4.list_quick_replies(uuid), v4.add_quick_reply(uuid, text, text, text),
  v4.delete_quick_reply(uuid, uuid) to service_role, tenant_bot;

-- Проверка (должна вернуть 1 и 3):
-- select (select count(*) from information_schema.tables
--          where table_schema = 'v4' and table_name = 'quick_replies') as t,
--        (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--          where n.nspname = 'v4' and p.proname in ('list_quick_replies', 'add_quick_reply',
--            'delete_quick_reply')) as fns;
