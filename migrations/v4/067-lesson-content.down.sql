drop function if exists v4.cabinet_complete(uuid, text, uuid, timestamptz);
drop function if exists v4.cabinet_lessons(uuid, text, timestamptz);
drop function if exists v4.set_lesson_content(uuid, uuid, text, text, text);
drop function if exists v4.list_lessons(uuid);
create or replace function v4.list_lessons(p_bot_id uuid)
returns table (id uuid, product_id uuid, title text, "position" integer, open_day integer)
language sql stable as $$
  select id, product_id, title, "position", open_day
  from v4.lessons
  where bot_id = p_bot_id
  order by product_id, "position", id
$$;
revoke all on function v4.list_lessons(uuid) from public, anon, authenticated;
grant execute on function v4.list_lessons(uuid) to service_role, tenant_bot;
alter table v4.lessons drop column if exists link;
alter table v4.lessons drop column if exists body;
