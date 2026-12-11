-- Набор через общий создатель заказа (разбор 06.12, 13.3; план, этап 3).
-- До 087 buy_bundle сам вставлял строку в v4.orders: без проверки, что товары
-- набора продаются, без страны покупателя, без блокировки покупателя (два
-- одновременных «Купить» давали два заказа). Теперь заказ создаёт
-- v4.create_order — те же проверки, номер и событие, что у любого заказа, — а
-- набор только ставит свою цену: подытог = цена набора, скидка набора —
-- скидкой (промо), позиции по 0, как и раньше. Валюта набора должна совпасть
-- с валютой заказа, иначе отказ (v4:bundle_currency), а не заказ в чужих деньгах.
-- Строки магазинов не меняются.

create or replace function v4.buy_bundle(
  p_bot_id uuid, p_buyer_id uuid, p_bundle_id uuid, p_created_by text default 'bot'
) returns uuid language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  b v4.bundles;
  existing uuid;
  buyer_country text;
  ids uuid[];
  o v4.orders;
  item record;
begin
  -- Цену набора в заказ пишет только эта функция (как промокод — apply_promo):
  -- роль магазина менять суммы заказа не может, поэтому definer и проверка магазина.
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  select * into b from v4.bundles where id = p_bundle_id and bot_id = p_bot_id and active;
  if not found then raise exception using errcode = 'P0001', message = 'v4:bundle_not_found'; end if;
  -- Блокировка покупателя: два одновременных «Купить» не создадут два заказа.
  select country into buyer_country from v4.buyers
   where id = p_buyer_id and bot_id = p_bot_id for update;
  if not found then raise exception using errcode = 'P0001', message = 'v4:buyer_not_found'; end if;
  select id into existing from v4.orders
   where bot_id = p_bot_id and buyer_id = p_buyer_id and bundle_id = p_bundle_id
     and status not in ('cancelled', 'expired')
   order by created_at, id limit 1;
  if existing is not null then return existing; end if;

  select array_agg(bi.product_id order by bi.product_id) into ids
    from v4.bundle_items bi where bi.bundle_id = b.id and bi.bot_id = p_bot_id;
  if ids is null then raise exception using errcode = 'P0001', message = 'v4:bundle_empty'; end if;

  o := v4.create_order(p_bot_id, p_buyer_id, buyer_country, ids, 0, false, p_created_by);
  if o.currency <> b.currency then
    raise exception using errcode = 'P0001', message = 'v4:bundle_currency';
  end if;

  update v4.order_items set price_minor = 0 where order_id = o.id and bot_id = p_bot_id;
  update v4.orders
     set bundle_id = b.id,
         subtotal_minor = b.price_minor,
         promo_discount_minor = b.discount_minor,
         total_minor = b.price_minor - b.discount_minor
   where id = o.id and bot_id = p_bot_id;

  for item in
    select bi.product_id, bi.qty from v4.bundle_items bi
     where bi.bundle_id = b.id and bi.bot_id = p_bot_id
  loop
    insert into v4.stock_moves (bot_id, product_id, delta, reason, external_ref, created_by)
    values (
      p_bot_id, item.product_id, -item.qty, 'sale',
      'bundle-sale:' || o.id::text || ':' || item.product_id::text, p_created_by
    );
  end loop;
  insert into v4.order_events (bot_id, order_id, kind, detail, created_by)
  values (p_bot_id, o.id, 'promo', jsonb_build_object(
    'bundle_id', b.id, 'subtotal_minor', b.price_minor,
    'discount_minor', b.discount_minor, 'total_minor', b.price_minor - b.discount_minor
  ), p_created_by);
  return o.id;
end $$;

revoke all on function v4.buy_bundle(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function v4.buy_bundle(uuid, uuid, uuid, text) to service_role, tenant_bot;

select v4.bump_schema(87);

-- Проверка (должно вернуть 87 и 0 строк):
-- select v4.schema_version();
-- select 1 from pg_proc where proname = 'buy_bundle' and prosrc ilike '%insert into v4.orders%';
