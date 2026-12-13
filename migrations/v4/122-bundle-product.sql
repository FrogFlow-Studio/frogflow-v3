-- v4/122: товар-набор, как в v3 (этап 9.2 плана 12.12, модуль bundles).
--
-- В v3 набор — обычный физический товар со своей ценой, а состав лежит рядом
-- (app_settings bundle:<id>, core/bundles). Перенос (107) копирует такой товар
-- в v4 как обычный: покупатель платил за набор, а остаток составляющих не
-- уменьшался, и набор продавался, когда составляющих уже не было. Теперь:
--  * у v4.bundles есть product_id — товар, который и есть набор; продаётся он
--    обычным путём (предложение, оформление, оплата), цена — цена товара;
--  * take_stock для строки товара-набора списывает составляющие (qty штук каждой,
--    ключ bundle-sale:<заказ>:<строка>:<составляющая>, повтор не двоит), отмена
--    и истечение возвращают их тем же триггером (return_stock_on_close, 106);
--  * составляющей не хватает или она снята с продажи — как у обычного товара:
--    предзаказ, если продавец включил его у набора, иначе «закончился» (v4:sold_out);
--  * product_stock набора: сколько наборов можно собрать из остатков;
--  * set_product_bundle — состав из панели, помощника и переноса; пустой состав
--    выключает набор (строка не удаляется).
-- Денежные таблицы не меняются. Схема только v4.

alter table v4.bundles add column if not exists product_id uuid;
create unique index if not exists bundles_one_per_product on v4.bundles (bot_id, product_id)
  where product_id is not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'bundles_product_fk') then
    alter table v4.bundles add constraint bundles_product_fk
      foreign key (bot_id, product_id) references v4.products (bot_id, id);
  end if;
end $$;

-- Активный состав товара-набора: составляющая и штук на один набор.
create or replace function v4.bundle_parts(p_bot_id uuid, p_product_id uuid)
returns table (product_id uuid, qty integer)
language sql stable as $$
  select bi.product_id, bi.qty
  from v4.bundles b join v4.bundle_items bi on bi.bundle_id = b.id and bi.bot_id = b.bot_id
  where b.bot_id = p_bot_id and b.product_id = p_product_id and b.active
  order by bi.product_id
$$;

-- Сколько наборов можно собрать сейчас; null — ни одна составляющая не ведёт склад.
create or replace function v4.bundle_on_hand(p_bot_id uuid, p_product_id uuid)
returns integer language sql stable as $$
  select case
    when bool_or(c.status <> 'active') then 0
    else min(case when c.track_stock then v4.stock_on_hand(p_bot_id, c.id) / bp.qty end)::integer
  end
  from v4.bundle_parts(p_bot_id, p_product_id) bp
  join v4.products c on c.id = bp.product_id and c.bot_id = p_bot_id
$$;

create or replace function v4.set_product_bundle(
  p_bot_id uuid, p_product_id uuid, p_items jsonb, p_by text default 'seller'
) returns jsonb language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  p v4.products;
  b v4.bundles;
  item jsonb;
  cid uuid;
  q integer;
  n integer := 0;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  select * into p from v4.products where id = p_product_id and bot_id = p_bot_id for update;
  if not found then raise exception using errcode = 'P0001', message = 'v4:product_not_found'; end if;
  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_items, '[]'::jsonb)) > 20 then
    raise exception using errcode = 'P0001', message = 'v4:bundle_items';
  end if;
  select * into b from v4.bundles where bot_id = p_bot_id and product_id = p_product_id for update;
  if b.id is null then
    if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then
      return jsonb_build_object('ok', true, 'items', 0, 'active', false);
    end if;
    insert into v4.bundles (bot_id, title, price_minor, discount_minor, currency, product_id)
    select p_bot_id, p.title, coalesce(p.base_price_minor, 0), 0, s.base_currency, p.id
    from v4.shops s where s.bot_id = p_bot_id
    returning * into b;
  end if;
  delete from v4.bundle_items where bundle_id = b.id and bot_id = p_bot_id;
  for item in select value from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    cid := (item->>'product_id')::uuid;
    q := coalesce((item->>'qty')::integer, 1);
    if cid = p_product_id or q < 1 or q > 99 then
      raise exception using errcode = 'P0001', message = 'v4:bundle_items';
    end if;
    -- Набор в наборе не бывает (как в v3).
    if exists (select 1 from v4.bundles x where x.bot_id = p_bot_id and x.product_id = cid and x.active) then
      raise exception using errcode = 'P0001', message = 'v4:bundle_nested';
    end if;
    if not exists (select 1 from v4.products c where c.id = cid and c.bot_id = p_bot_id) then
      raise exception using errcode = 'P0001', message = 'v4:product_not_found';
    end if;
    insert into v4.bundle_items (bot_id, bundle_id, product_id, qty)
    values (p_bot_id, b.id, cid, q)
    on conflict (bundle_id, product_id) do update set qty = v4.bundle_items.qty + excluded.qty;
    n := n + 1;
  end loop;
  update v4.bundles set active = n > 0, title = p.title where id = b.id;
  return jsonb_build_object('ok', true, 'items', n, 'active', n > 0, 'bundle_id', b.id);
end $$;

-- Состав для панели и помощника: составляющие с названием и остатком.
create or replace function v4.product_bundle(p_bot_id uuid, p_product_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object(
    'on_hand', v4.bundle_on_hand(p_bot_id, p_product_id),
    'items', coalesce(jsonb_agg(jsonb_build_object(
      'product_id', c.id, 'title', c.title, 'variant_label', c.variant_label, 'qty', bp.qty,
      'status', c.status, 'track_stock', c.track_stock,
      'on_hand', case when c.track_stock then v4.stock_on_hand(p_bot_id, c.id) end)
      order by c.title, c.id) filter (where c.id is not null), '[]'::jsonb))
  from v4.bundle_parts(p_bot_id, p_product_id) bp
  right join (select 1) one on true
  left join v4.products c on c.id = bp.product_id and c.bot_id = p_bot_id
$$;

create or replace function v4.take_stock(p_bot_id uuid, p_order_id uuid, p_by text)
returns void language plpgsql as $$
declare
  item record;
  part record;
  short boolean;
begin
  for item in
    select oi.id, oi.product_id, p.preorder, p.preorder_from, p.track_stock,
           exists (select 1 from v4.bundle_parts(p_bot_id, oi.product_id)) as is_bundle
    from v4.order_items oi
    join v4.products p on p.id = oi.product_id and p.bot_id = oi.bot_id
    where oi.order_id = p_order_id and oi.bot_id = p_bot_id
    order by oi.id
  loop
    if item.is_bundle then
      -- Набор (122): составляющие под замком, по qty штук каждой; списано всё или ничего.
      short := false;
      for part in
        select bp.product_id, bp.qty, c.status, c.track_stock
        from v4.bundle_parts(p_bot_id, item.product_id) bp
        join v4.products c on c.id = bp.product_id and c.bot_id = p_bot_id
        order by bp.product_id
      loop
        perform 1 from v4.products where id = part.product_id and bot_id = p_bot_id for update;
        if part.status <> 'active'
           or (part.track_stock and v4.stock_on_hand(p_bot_id, part.product_id) < part.qty) then
          short := true;
        end if;
      end loop;
      if not short then
        for part in
          select bp.product_id, bp.qty, c.track_stock
          from v4.bundle_parts(p_bot_id, item.product_id) bp
          join v4.products c on c.id = bp.product_id and c.bot_id = p_bot_id
          where c.track_stock
          order by bp.product_id
        loop
          perform v4.move_stock(p_bot_id, part.product_id, -part.qty, 'sale',
            'bundle-sale:' || p_order_id::text || ':' || item.id::text || ':' || part.product_id::text, p_by);
        end loop;
      elsif item.preorder then
        insert into v4.order_events (bot_id, order_id, kind, detail, created_by)
        values (p_bot_id, p_order_id, 'preorder', jsonb_build_object(
          'item_id', item.id, 'product_id', item.product_id, 'from', item.preorder_from, 'bundle', true), p_by);
      else
        raise exception using errcode = 'P0001', message = 'v4:sold_out';
      end if;
      continue;
    end if;
    if not item.track_stock then continue; end if;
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

-- Склад товара для карточки: у набора — сколько наборов собирается из остатков.
create or replace function v4.product_stock(p_bot_id uuid, p_product_id uuid)
returns table (track_stock boolean, on_hand integer, preorder boolean, preorder_from date)
language sql stable as $$
  select
    case when exists (select 1 from v4.bundle_parts(p.bot_id, p.id))
         then v4.bundle_on_hand(p.bot_id, p.id) is not null else p.track_stock end,
    case when exists (select 1 from v4.bundle_parts(p.bot_id, p.id))
         then v4.bundle_on_hand(p.bot_id, p.id) else v4.stock_on_hand(p.bot_id, p.id) end,
    p.preorder, p.preorder_from
  from v4.products p where p.bot_id = p_bot_id and p.id = p_product_id
$$;

revoke all on function v4.bundle_parts(uuid, uuid) from public, anon, authenticated;
revoke all on function v4.bundle_on_hand(uuid, uuid) from public, anon, authenticated;
revoke all on function v4.set_product_bundle(uuid, uuid, jsonb, text) from public, anon, authenticated;
revoke all on function v4.product_bundle(uuid, uuid) from public, anon, authenticated;
revoke all on function v4.take_stock(uuid, uuid, text) from public, anon, authenticated;
revoke all on function v4.product_stock(uuid, uuid) from public, anon, authenticated;
grant execute on function v4.bundle_parts(uuid, uuid) to service_role, tenant_bot;
grant execute on function v4.bundle_on_hand(uuid, uuid) to service_role, tenant_bot;
grant execute on function v4.set_product_bundle(uuid, uuid, jsonb, text) to service_role, tenant_bot;
grant execute on function v4.product_bundle(uuid, uuid) to service_role, tenant_bot;
grant execute on function v4.take_stock(uuid, uuid, text) to service_role, tenant_bot;
grant execute on function v4.product_stock(uuid, uuid) to service_role, tenant_bot;

select v4.bump_schema(122);

-- Проверка (должно вернуть 122 и 1):
-- select v4.schema_version();
-- select count(*) from information_schema.columns
--   where table_schema = 'v4' and table_name = 'bundles' and column_name = 'product_id';
