-- Кнопка счёта несёт id заказа (разбор 06.12, 12.6). Ссылку и замок отмены
-- ставим только если заказ этого покупателя: чужая кнопка не запирает чужой заказ.
-- Схема только v4. Файлы 001–081 не меняются.

create or replace function v4.order_for_buyer(p_bot_id uuid, p_order_id uuid, p_buyer_id uuid)
returns boolean language sql stable security invoker set search_path = v4, pg_temp as $$
  select exists (
    select 1 from v4.orders
    where bot_id = p_bot_id and id = p_order_id and buyer_id = p_buyer_id
  )
$$;

revoke all on function v4.order_for_buyer(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function v4.order_for_buyer(uuid, uuid, uuid) to service_role, tenant_bot;

-- Проверка (должна вернуть false):
-- select v4.order_for_buyer('00000000-0000-4000-8000-000000000000',
--   '00000000-0000-4000-8000-000000000000', '00000000-0000-4000-8000-000000000000');
