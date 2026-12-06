-- Откат v4/090: два блока, как в 017 и 073; версия схемы 89.
drop function if exists v4.blocked_buyers(uuid, uuid[]);
create or replace function v4.block_buyer(p_bot_id uuid, p_buyer_id uuid, p_by text, p_now timestamptz default now())
returns boolean language sql as $$
  with b as (
    update v4.buyers set blocked_at = p_now, blocked_by = p_by
    where bot_id = p_bot_id and id = p_buyer_id and blocked_at is null returning 1)
  select exists (select 1 from b)
$$;
create or replace function v4.unblock_buyer(p_bot_id uuid, p_buyer_id uuid)
returns boolean language sql as $$
  with b as (
    update v4.buyers set blocked_at = null, blocked_by = null
    where bot_id = p_bot_id and id = p_buyer_id and blocked_at is not null returning 1)
  select exists (select 1 from b)
$$;

grant execute on function v4.block_buyer(uuid, uuid, text, timestamptz), v4.unblock_buyer(uuid, uuid)
  to service_role, tenant_bot;
revoke all on function v4.block_buyer(uuid, uuid, text, timestamptz), v4.unblock_buyer(uuid, uuid)
  from public, anon, authenticated;

create or replace function v4.block_buyer(
  p_bot_id uuid, p_buyer_id uuid, p_reason text, p_by text
) returns void language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  insert into v4.buyer_blocks (bot_id, buyer_id, reason, blocked_by)
  values (p_bot_id, p_buyer_id, p_reason, p_by)
  on conflict (bot_id, buyer_id) do update
    set reason = excluded.reason, blocked_by = excluded.blocked_by;
  insert into v4.team_log (bot_id, action, actor, buyer_id, detail)
  values (p_bot_id, 'block', p_by, p_buyer_id, p_reason);
end $$;

create or replace function v4.unblock_buyer(p_bot_id uuid, p_buyer_id uuid, p_by text)
returns void language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  delete from v4.buyer_blocks where bot_id = p_bot_id and buyer_id = p_buyer_id;
  insert into v4.team_log (bot_id, action, actor, buyer_id, detail)
  values (p_bot_id, 'unblock', p_by, p_buyer_id, null);
end $$;

create or replace function v4.buyer_block(p_bot_id uuid, p_buyer_id uuid)
returns text language sql stable security invoker set search_path = v4, pg_temp as $$
  select reason from v4.buyer_blocks where bot_id = p_bot_id and buyer_id = p_buyer_id
$$;

update v4.schema_version set version = 89, updated_at = now() where id and version = 90;
