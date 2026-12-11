-- Откат 098: решение помощника снова без номера предложения (тело 050).
drop function if exists v4.assistant_decide(uuid, text, boolean, timestamptz, bigint);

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

revoke all on function v4.assistant_decide(uuid, text, boolean, timestamptz)
  from public, anon, authenticated;
grant execute on function v4.assistant_decide(uuid, text, boolean, timestamptz)
  to service_role, tenant_bot;

update v4.schema_version set version = 97, updated_at = now() where id and version = 98;
