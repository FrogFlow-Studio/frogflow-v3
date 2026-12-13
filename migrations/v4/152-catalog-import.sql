-- v4/152: каталог файлом (Excel/CSV) и из Google Таблицы у магазина v4 (вопрос 18,
-- 13.12). Разбор файла и сопоставление строк с товарами — тот же код, что у v3
-- (core/catalog/import, sheet). Здесь — запись: catalog_index отдаёт основные
-- товары (без вариантов) с текущими значениями для сравнения, import_product
-- создаёт или правит один товар одной транзакцией. null в параметре — колонки
-- в файле нет, поле не трогаем. Остаток — через инвентаризацию (stocktake) с
-- ключом строки импорта: повтор того же файла склад второй раз не двигает, а
-- товар с остатком становится складским. Сертификат файлом не правится. id
-- товаров v4 те же, что в v3, поэтому артикулы (settings.catalog_skus) и память
-- таблицы (catalog_sheet_state) после переезда работают как были. Схема только v4.

create or replace function v4.catalog_index(p_bot_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object(
    'currency', (select s.base_currency from v4.shops s where s.bot_id = p_bot_id),
    'products', coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'title', p.title, 'kind', p.kind, 'status', p.status,
      'price_minor', p.base_price_minor, 'description', coalesce(p.description, ''),
      'keywords', array_to_string(p.keywords, ', '), 'physical', p.physical,
      'track_stock', p.track_stock,
      'on_hand', case when p.track_stock then v4.stock_on_hand(p.bot_id, p.id) end,
      'photos', coalesce(array_length(p.photo_paths, 1), 0)) order by p.id)
      from v4.products p
      where p.bot_id = p_bot_id and p.parent_id is null), '[]'::jsonb))
$$;

create or replace function v4.import_product(
  p_bot_id uuid, p_product_id uuid, p_title text, p_price_minor bigint,
  p_description text, p_keywords text[], p_active boolean, p_physical boolean,
  p_stock integer, p_ref text, p_created_by text
) returns uuid language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  pid uuid;
  cur v4.products;
  t text := left(btrim(coalesce(p_title, '')), 200);
begin
  if (p_price_minor is not null and p_price_minor < 0) or (p_stock is not null and p_stock < 0)
     or (p_stock is not null and coalesce(p_ref, '') = '') then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  if p_product_id is null then
    if t = '' then raise exception using errcode = 'P0001', message = 'v4:bad_status'; end if;
    insert into v4.products (bot_id, title, kind, base_price_minor, description, keywords,
                             physical, track_stock, status, archived_at)
    values (p_bot_id, t, 'file', coalesce(p_price_minor, 0),
            left(nullif(btrim(coalesce(p_description, '')), ''), 4000), coalesce(p_keywords, '{}'),
            coalesce(p_physical, false) or p_stock is not null, p_stock is not null,
            case when coalesce(p_active, true) then 'active' else 'archived' end,
            case when coalesce(p_active, true) then null else now() end)
    returning id into pid;
  else
    select * into cur from v4.products
     where id = p_product_id and bot_id = p_bot_id and parent_id is null for update;
    if not found then raise exception using errcode = 'P0001', message = 'v4:product_not_found'; end if;
    if cur.kind = 'gift' then raise exception using errcode = 'P0001', message = 'v4:bad_status'; end if;
    update v4.products set
      title = case when t = '' then title else t end,
      base_price_minor = coalesce(p_price_minor, base_price_minor),
      description = case when p_description is null then description
                         else left(nullif(btrim(p_description), ''), 4000) end,
      keywords = coalesce(p_keywords, keywords),
      physical = coalesce(p_physical, physical) or p_stock is not null,
      track_stock = track_stock or p_stock is not null,
      status = case when p_active is null then status when p_active then 'active' else 'archived' end,
      archived_at = case when p_active is null then archived_at when p_active then null
                         else coalesce(archived_at, now()) end
     where id = cur.id
    returning id into pid;
  end if;
  if p_stock is not null then
    perform v4.stocktake(p_bot_id, pid, p_stock, p_ref, coalesce(p_created_by, 'import'));
  end if;
  return pid;
end $$;

revoke all on function v4.catalog_index(uuid) from public, anon, authenticated;
grant execute on function v4.catalog_index(uuid) to service_role, tenant_bot;
revoke all on function v4.import_product(uuid, uuid, text, bigint, text, text[], boolean, boolean, integer, text, text)
  from public, anon, authenticated;
grant execute on function v4.import_product(uuid, uuid, text, bigint, text, text[], boolean, boolean, integer, text, text)
  to service_role, tenant_bot;

select v4.bump_schema(152);

-- Проверка (должно вернуть 152 и 2):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'v4' and p.proname in ('catalog_index', 'import_product');
