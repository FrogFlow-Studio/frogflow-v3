-- Откат v4/118: шаг выдачи снова без уведомления покупателю (как в 024).
-- Уже поставленные уведомления fulfill_step остаются в очереди как есть.

create or replace function v4.advance_fulfillment(
  p_bot_id uuid, p_order_id uuid, p_step text, p_created_by text
) returns text language plpgsql as $$
declare
  last_step text;
  expect text;
begin
  perform 1 from v4.orders where id = p_order_id and bot_id = p_bot_id for update;
  if not found then raise exception using errcode = 'P0001', message = 'v4:order_not_found'; end if;
  select step into last_step from v4.fulfillment_steps
   where order_id = p_order_id order by id desc limit 1;
  expect := case last_step
    when 'accepted' then 'working'
    when 'working' then 'ready'
    when 'ready' then 'handed'
    else 'accepted' end;
  if last_step = 'handed' or p_step is distinct from expect then
    raise exception using errcode = 'P0001', message = 'v4:bad_step';
  end if;
  insert into v4.fulfillment_steps (bot_id, order_id, step, created_by)
  values (p_bot_id, p_order_id, p_step, p_created_by);
  if p_step = 'accepted' then
    perform v4.open_case(p_bot_id, 'fulfillment', 'order:' || p_order_id::text, p_created_by,
      null, p_order_id, jsonb_build_object('step', p_step));
  end if;
  return p_step;
end $$;

update v4.schema_version set version = 117, updated_at = now() where id and version = 118;
