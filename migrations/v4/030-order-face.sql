-- Лицо заказа для карточки в чате: шаг выдачи и «этот чек уже был».
-- Схема только v4. public не трогаем.

create or replace function v4.order_step(p_bot_id uuid, p_order_id uuid)
returns text language sql stable as $$
  select step from v4.fulfillment_steps
  where bot_id = p_bot_id and order_id = p_order_id
  order by id desc
  limit 1
$$;

-- Повтор того же файла не пишет вторую строку чека.
create or replace function v4.receipt_seen(p_bot_id uuid, p_fingerprint text)
returns boolean language sql stable as $$
  select exists (
    select 1 from v4.receipts
    where bot_id = p_bot_id and fingerprint = lower(p_fingerprint)
  )
$$;

revoke all on function
  v4.order_step(uuid, uuid),
  v4.receipt_seen(uuid, text)
  from public, anon, authenticated;
grant execute on function
  v4.order_step(uuid, uuid),
  v4.receipt_seen(uuid, text)
  to service_role, tenant_bot;

-- Проверка (должна вернуть обе функции):
-- select count(*) from pg_proc p
--   join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('order_step', 'receipt_seen');
