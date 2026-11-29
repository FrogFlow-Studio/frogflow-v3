-- откат v4/044: лист заказа как в 032, без трек-номера; функция и таблица уходят.
create or replace function v4.order_sheet(p_bot_id uuid, p_order_id uuid)
returns jsonb language sql stable as $$
  select jsonb_build_object(
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
          'kind', e.kind, 'by', e.created_by, 'at', e.created_at)
        order by e.id)
      from v4.order_events e
      where e.bot_id = p_bot_id and e.order_id = p_order_id), '[]'::jsonb),
    'receipt', (
      select jsonb_build_object(
        'fingerprint', r.fingerprint, 'status', r.status, 'path', r.storage_path)
      from v4.receipts r
      where r.bot_id = p_bot_id and r.order_id = p_order_id
      order by r.submitted_at desc, r.id desc
      limit 1),
    'step', v4.order_step(p_bot_id, p_order_id))
  where exists (
    select 1 from v4.orders o where o.id = p_order_id and o.bot_id = p_bot_id)
$$;

drop function if exists v4.order_tracking(uuid, uuid);
drop function if exists v4.set_tracking(uuid, uuid, text, text, text, text, text);
drop table if exists v4.shipments;
