-- Откат 122: товар-набор. take_stock и product_stock — как в 106; состав (bundle_items) остаётся,
-- связь набора с товаром снимается.

drop function if exists v4.product_bundle(uuid, uuid);
drop function if exists v4.set_product_bundle(uuid, uuid, jsonb, text);

-- Списать остаток под строки заказа: по одной штуке на строку (ключ item:<id>,
-- повтор не двоит). Остатка нет: предзаказ — событие без списания, иначе отказ.
create or replace function v4.take_stock(p_bot_id uuid, p_order_id uuid, p_by text)
returns void language plpgsql as $$
declare
  item record;
begin
  for item in
    select oi.id, oi.product_id, p.preorder, p.preorder_from
    from v4.order_items oi
    join v4.products p on p.id = oi.product_id and p.bot_id = oi.bot_id
    where oi.order_id = p_order_id and oi.bot_id = p_bot_id and p.track_stock
    order by oi.id
  loop
    perform 1 from v4.products where id = item.product_id and bot_id = p_bot_id for update;
    if v4.stock_on_hand(p_bot_id, item.product_id) >= 1 then
      perform v4.move_stock(p_bot_id, item.product_id, -1, 'sale', 'item:' || item.id::text, p_by);
    elsif item.preorder then
      insert into v4.order_events (bot_id, order_id, kind, detail, created_by)
      values (p_bot_id, p_order_id, 'preorder', jsonb_build_object(
        'item_id', item.id, 'product_id', item.product_id, 'from', item.preorder_from), p_by);
    else
      raise exception using errcode = 'P0001', message = 'v4:sold_out';
    end if;
  end loop;
end $$;
revoke all on function v4.take_stock(uuid, uuid, text) from public, anon, authenticated;
grant execute on function v4.take_stock(uuid, uuid, text) to service_role, tenant_bot;

-- Склад одного товара для карточки в чате: без чтения всего каталога.
create or replace function v4.product_stock(p_bot_id uuid, p_product_id uuid)
returns table (track_stock boolean, on_hand integer, preorder boolean, preorder_from date)
language sql stable as $$
  select p.track_stock, v4.stock_on_hand(p.bot_id, p.id), p.preorder, p.preorder_from
  from v4.products p where p.bot_id = p_bot_id and p.id = p_product_id
$$;
revoke all on function v4.product_stock(uuid, uuid) from public, anon, authenticated;
grant execute on function v4.product_stock(uuid, uuid) to service_role, tenant_bot;


drop function if exists v4.bundle_on_hand(uuid, uuid);
drop function if exists v4.bundle_parts(uuid, uuid);
alter table v4.bundles drop constraint if exists bundles_product_fk;
drop index if exists v4.bundles_one_per_product;
alter table v4.bundles drop column if exists product_id;

update v4.schema_version set version = 121, updated_at = now() where id and version = 122;
