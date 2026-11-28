-- Лист заказа и карточка покупателя для дня продавца.
-- Схема только v4. public не трогаем.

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

create or replace function v4.buyer_card(p_bot_id uuid, p_buyer_id uuid)
returns jsonb language sql stable as $$
  select jsonb_build_object(
    'orders', (select count(*) from v4.orders o
               where o.bot_id = p_bot_id and o.buyer_id = p_buyer_id),
    'blocked', b.blocked_at is not null,
    'language', b.language,
    'channel', (
      select c.channel from v4.buyer_channels c
      where c.bot_id = b.bot_id and c.buyer_id = b.id
      order by c.last_inbound_at desc nulls last, c.channel, c.external_id
      limit 1))
  from v4.buyers b
  where b.bot_id = p_bot_id and b.id = p_buyer_id
$$;

-- Строка дела продавца видна ему на «Сегодня», не только оператору.
update v4.case_policies set owner = 'seller' where kind = 'seller_request';

revoke all on function v4.order_sheet(uuid, uuid), v4.buyer_card(uuid, uuid)
  from public, anon, authenticated;
grant execute on function v4.order_sheet(uuid, uuid), v4.buyer_card(uuid, uuid)
  to service_role, tenant_bot;

-- Проверка (должна вернуть обе функции):
-- select count(*) from pg_proc p
--   join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('order_sheet', 'buyer_card');
