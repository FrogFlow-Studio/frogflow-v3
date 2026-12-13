-- Откат 130: курьер по заказу. Строки передачи курьеру (без номера и ссылки
-- их не удержит прежняя проверка) уходят вместе с полями; трек-номера остаются.
drop function if exists v4.set_courier(uuid, uuid, text, text, text, text, text);

create or replace function v4.order_tracking(p_bot_id uuid, p_order_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object('number', s.number, 'url', s.url, 'carrier', s.carrier)
  from v4.shipments s
  where s.bot_id = p_bot_id and s.order_id = p_order_id
  order by s.id desc
  limit 1
$$;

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
    'step', v4.order_step(p_bot_id, p_order_id),
    'tracking', (
      select jsonb_build_object('number', s.number, 'url', s.url, 'carrier', s.carrier)
      from v4.shipments s
      where s.bot_id = p_bot_id and s.order_id = p_order_id
      order by s.id desc
      limit 1))
  where exists (
    select 1 from v4.orders o where o.id = p_order_id and o.bot_id = p_bot_id)
$$;

delete from v4.shipments where provider is not null;
alter table v4.shipments drop constraint if exists shipments_has_target;
alter table v4.shipments add constraint shipments_check check (number is not null or url is not null);
alter table v4.shipments drop column if exists courier_phone, drop column if exists provider;

update v4.schema_version set version = 129, updated_at = now() where id and version = 130;
