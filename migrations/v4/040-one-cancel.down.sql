create or replace function v4.cancel_by_buyer(p_bot_id uuid, p_order_id uuid, p_created_by text)
returns boolean
language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  perform 1 from v4.orders where bot_id = p_bot_id and id = p_order_id and status = 'open' for update;
  if not found then return false; end if;
  if not v4.buyer_can_cancel(p_bot_id, p_order_id) then return false; end if;
  return v4.close_order(p_bot_id, p_order_id, 'cancelled', 'buyer', p_created_by);
end $$;
grant execute on function v4.cancel_by_buyer(uuid, uuid, text) to service_role, tenant_bot;
