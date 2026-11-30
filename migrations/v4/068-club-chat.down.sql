drop function if exists v4.club_chat_of(uuid, uuid);
drop function if exists v4.set_stream_chat(uuid, uuid, text, text);
drop function if exists v4.set_club_chat(uuid, uuid, text, text);
drop function if exists v4.club_remove_result(uuid, uuid, text, timestamptz);
drop function if exists v4.club_invite_result(uuid, uuid, text, text, timestamptz);
drop function if exists v4.claim_club_invite(uuid, uuid, text, timestamptz);
drop function if exists v4.club_chat_plan(uuid, uuid);
drop table if exists v4.club_members;
drop function if exists v4.list_streams(uuid, uuid);
create or replace function v4.list_streams(p_bot_id uuid, p_product_id uuid)
returns table (id uuid, title text, starts_at timestamptz, enroll_until timestamptz, students integer)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select s.id, s.title, s.starts_at, s.enroll_until,
    (select count(*)::integer from v4.access a
      where a.bot_id = s.bot_id and a.product_id = s.product_id and a.status = 'active'
        and v4.course_start(a.id) = s.starts_at)
  from v4.course_streams s
  where s.bot_id = p_bot_id and s.product_id = p_product_id
  order by s.starts_at, s.id
$$;
revoke all on function v4.list_streams(uuid, uuid) from public, anon, authenticated;
grant execute on function v4.list_streams(uuid, uuid) to service_role, tenant_bot;
revoke update (club_chat_id) on v4.products from tenant_bot;
alter table v4.course_streams drop column if exists chat_id;
