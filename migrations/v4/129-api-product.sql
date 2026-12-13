-- v4/129: правка товара через публичный API (этап 9.9 плана 12.12, модуль public_api).
--
-- В v3 `PATCH /api/v1/products/<id>` (ключ с правом записи) меняет остаток (null —
-- без учёта склада), цену и «в продаже». У магазина на v4 до сих пор был ответ 409.
-- Сама правка идёт теми же функциями, что панель (save_product, save_variant,
-- stocktake, set_variant_active); здесь только чтение товара по id — и основного,
-- и варианта, в любом статусе, — чтобы API знал, что именно правит.
-- Денежные таблицы не меняются. Схема только v4.

create or replace function v4.api_product(p_bot_id uuid, p_product_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object(
    'id', p.id,
    'parent_id', p.parent_id,
    'title', p.title,
    'variant', p.variant_label,
    'kind', p.kind,
    'status', p.status,
    'price_minor', p.base_price_minor,
    'description', p.description,
    'track_stock', p.track_stock,
    'physical', p.physical,
    'on_hand', v4.stock_on_hand(p.bot_id, p.id)
  )
  from v4.products p
  where p.bot_id = p_bot_id and p.id = p_product_id
$$;

revoke all on function v4.api_product(uuid, uuid) from public, anon, authenticated;
grant execute on function v4.api_product(uuid, uuid) to service_role, tenant_bot;

select v4.bump_schema(129);

-- Проверка (должно вернуть 129 и 1):
-- select v4.schema_version();
-- select count(*) from pg_proc where proname = 'api_product';
