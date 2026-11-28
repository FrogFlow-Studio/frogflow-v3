-- Первая фотография товара для карточки в чате. Нет снимка — пусто.
-- Схема только v4. public не трогаем.

create or replace function v4.product_photo(p_bot_id uuid, p_product_id uuid)
returns text language sql stable as $$
  select (p.photo_paths || coalesce(par.photo_paths, '{}'))[1]
  from v4.products p
  left join v4.products par on par.id = p.parent_id
  where p.bot_id = p_bot_id and p.id = p_product_id
$$;

revoke all on function v4.product_photo(uuid, uuid) from public, anon, authenticated;
grant execute on function v4.product_photo(uuid, uuid) to service_role, tenant_bot;

-- Проверка (должна вернуть функцию):
-- select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and proname = 'product_photo';
