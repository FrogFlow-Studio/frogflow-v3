-- 138: фото упаковки покупателю (этап 10.8). Продавец загружает фото
-- собранного заказа (ключ хранилища под префиксом магазина, как фото товара
-- 079), база ставит покупателю уведомление order_photo. «Один раз» — ключ
-- уведомления по заказу и фото: повтор той же картинки второй раз не уходит.

create or replace function v4.send_order_photo(p_bot_id uuid, p_order_id uuid, p_path text)
returns boolean language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  o v4.orders;
begin
  if p_path is null or left(p_path, 37) <> p_bot_id::text || '/' or p_path like '%..%' then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  select * into o from v4.orders where id = p_order_id and bot_id = p_bot_id;
  if not found then raise exception using errcode = 'P0001', message = 'v4:order_not_found'; end if;
  if o.status in ('cancelled', 'expired') then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  return v4.notify(p_bot_id, 'buyer', 'now', 'order_photo',
    'order_photo:' || o.id::text || ':' || md5(p_path), null, o.id,
    jsonb_build_object('buyer_id', o.buyer_id, 'order_no', o.no, 'photo_path', p_path));
end $$;

revoke all on function v4.send_order_photo(uuid, uuid, text) from public, anon, authenticated;
grant execute on function v4.send_order_photo(uuid, uuid, text) to service_role, tenant_bot;

select v4.bump_schema(138);

-- Проверка (должно вернуть 138 и 1):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'v4' and p.proname = 'send_order_photo';
