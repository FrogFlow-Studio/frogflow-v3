-- Витрина сайта на данных v4 (решение Якова 06.12: после перехода всё, что
-- добавлено в v4, работает везде — витрина, API, страница курса). До сих пор
-- витрина магазина v4 читала каталог v3: товар из панели v4 на сайте не был
-- виден, цена из панели не менялась. Здесь одно чтение каталога для витрины и
-- публичного API: продаваемые товары с вариантами, фото, остатком и языками
-- файлов. Только чтение, схема только v4.

create or replace function v4.store_products(p_bot_id uuid)
returns table (
  id uuid, parent_id uuid, title text, variant_label text, description text, kind text,
  physical boolean, price_minor bigint, currency text, photo_paths text[], keywords text[],
  track_stock boolean, on_hand integer, files jsonb, created_at timestamptz
) language sql stable as $$
  select p.id, p.parent_id, p.title, p.variant_label, p.description, p.kind, p.physical,
    p.base_price_minor, s.base_currency, p.photo_paths, p.keywords, p.track_stock,
    case when p.track_stock then v4.stock_on_hand(p.bot_id, p.id) end,
    -- Файлы — только имя и язык: ключи хранилища витрине не нужны (файл — после оплаты).
    coalesce((select jsonb_agg(jsonb_build_object('name', f.file_name, 'lang', f.language)
                               order by f.language nulls first, f.sort, f.id)
              from v4.product_files f
              where f.bot_id = p.bot_id and f.product_id = p.id and f.removed_at is null), '[]'),
    p.created_at
  from v4.products p
  join v4.shops s on s.bot_id = p.bot_id
  where p.bot_id = p_bot_id and p.status = 'active' and p.archived_at is null
    and (p.parent_id is null or exists (
      select 1 from v4.products t
      where t.bot_id = p.bot_id and t.id = p.parent_id and t.status = 'active' and t.archived_at is null))
  order by p.created_at, p.id
$$;

revoke all on function v4.store_products(uuid) from public, anon, authenticated;
grant execute on function v4.store_products(uuid) to service_role, tenant_bot;

-- Проверка (должна вернуть строки активных товаров магазина):
-- select id, title, price_minor, currency from v4.store_products('<bot_id>');
