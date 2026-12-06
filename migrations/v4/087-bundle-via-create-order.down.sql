-- Откат v4/087: buy_bundle снова вставляет заказ сам (как в 073), версия схемы 86.
create or replace function v4.buy_bundle(
  p_bot_id uuid, p_buyer_id uuid, p_bundle_id uuid, p_created_by text default 'bot'
) returns uuid language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  b v4.bundles;
  existing uuid;
  o_id uuid;
  n bigint;
  item record;
begin
  select * into b from v4.bundles where id = p_bundle_id and bot_id = p_bot_id and active;
  if not found then raise exception using errcode = 'P0001', message = 'v4:bundle_not_found'; end if;
  select id into existing from v4.orders
   where bot_id = p_bot_id and buyer_id = p_buyer_id and bundle_id = p_bundle_id
     and status not in ('cancelled', 'expired')
   order by created_at, id limit 1;
  if existing is not null then return existing; end if;

  insert into v4.order_counters as c (bot_id, last_no) values (p_bot_id, 1)
    on conflict (bot_id) do update set last_no = c.last_no + 1
    returning last_no into n;
  insert into v4.orders (
    bot_id, no, buyer_id, currency, subtotal_minor, points_used, points_discount_minor,
    promo_discount_minor, total_minor, created_by, bundle_id
  ) values (
    p_bot_id, n, p_buyer_id, b.currency, b.price_minor, 0, 0,
    b.discount_minor, b.price_minor - b.discount_minor, p_created_by, b.id
  ) returning id into o_id;

  for item in
    select bi.product_id, bi.qty, p.title
    from v4.bundle_items bi
    join v4.products p on p.id = bi.product_id and p.bot_id = bi.bot_id
    where bi.bundle_id = b.id and bi.bot_id = p_bot_id
  loop
    insert into v4.order_items (bot_id, order_id, product_id, title, price_minor)
    values (p_bot_id, o_id, item.product_id, item.title, 0);
    insert into v4.stock_moves (bot_id, product_id, delta, reason, external_ref, created_by)
    values (
      p_bot_id, item.product_id, -item.qty, 'sale',
      'bundle-sale:' || o_id::text || ':' || item.product_id::text, p_created_by
    );
  end loop;
  insert into v4.order_events (bot_id, order_id, kind, detail, created_by)
  values (p_bot_id, o_id, 'created', jsonb_build_object('bundle_id', b.id), p_created_by);
  return o_id;
end $$;

update v4.schema_version set version = 86, updated_at = now() where id and version = 87;
