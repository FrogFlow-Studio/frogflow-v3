-- v4/106: склад в чате и предзаказ (разбор 18.4).
-- 1. НАХОДКА: заказ из чата (claim_offer) не списывал остаток — товар со складом
--    продавался без конца, а отмена такого заказа ещё и прибавляла остаток
--    (return_stock_on_close возвращал то, что не списывалось). Теперь списание —
--    одна функция take_stock для place_order и claim_offer, а возврат при отмене
--    возвращает ровно списанное (по строкам stock_moves этого заказа).
-- 2. Предзаказ, как в v3 (core/preorder): у товара preorder и необязательная дата
--    отправки preorder_from. Нет остатка и предзаказ включён — заказ принимается
--    без списания, в истории заказа событие preorder. Нет остатка и предзаказа нет —
--    v4:sold_out, заказ не создаётся.
-- Схема только v4.

alter table v4.products add column if not exists preorder boolean not null default false;
alter table v4.products add column if not exists preorder_from date;
grant update (preorder, preorder_from) on v4.products to tenant_bot;

alter table v4.order_events drop constraint if exists order_events_kind_check;
alter table v4.order_events add constraint order_events_kind_check check (kind in (
  'created', 'payment', 'paid', 'overpaid', 'payment_on_closed', 'currency_mismatch',
  'refund', 'chargeback', 'receipt_submitted', 'receipt_accepted', 'receipt_rejected',
  'expired', 'cancelled', 'fulfilled', 'promo', 'gift', 'gift_returned', 'preorder'
));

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

create or replace function v4.place_order(
  p_bot_id uuid, p_buyer_id uuid, p_country text, p_product_ids uuid[],
  p_points integer default 0, p_is_test boolean default false, p_created_by text default 'bot'
) returns v4.orders language plpgsql as $$
declare
  o v4.orders;
  item record;
begin
  o := v4.create_order(p_bot_id, p_buyer_id, p_country, p_product_ids, p_points, p_is_test, p_created_by);
  perform v4.take_stock(p_bot_id, o.id, p_created_by);
  return o;
end $$;

create or replace function v4.claim_offer(
  p_bot_id uuid, p_buyer_id uuid, p_offer_id text, p_now timestamptz default now()
) returns jsonb language plpgsql as $$
declare
  f v4.offers;
  ctry text;
  q record;
  o v4.orders;
begin
  select * into f from v4.offers where id = upper(p_offer_id) and bot_id = p_bot_id for update;
  if not found or f.buyer_id <> p_buyer_id then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if f.order_id is not null then
    select * into o from v4.orders where id = f.order_id;
    return jsonb_build_object('ok', true, 'order_id', o.id, 'order_no', o.no, 'reused', true,
                              'status', o.status);
  end if;
  if f.mode = 'shadow' then return jsonb_build_object('ok', false, 'reason', 'shadow'); end if;
  if f.expires_at <= p_now then return jsonb_build_object('ok', false, 'reason', 'expired'); end if;
  select country into ctry from v4.buyers where bot_id = p_bot_id and id = p_buyer_id;
  select * into q from v4.quote(p_bot_id, f.product_ids, ctry);
  if q.currency <> f.currency or q.total_minor <> f.total_minor
     or exists (select 1 from unnest(f.product_ids) u(id) where v4.product_details(p_bot_id, u.id, null) is null) then
    return jsonb_build_object('ok', false, 'reason', 'price_changed');
  end if;
  o := v4.create_order(p_bot_id, p_buyer_id, ctry, f.product_ids, 0, f.mode = 'test', 'buyer');
  -- Склад (106): заказ из чата списывает остаток, как place_order; нет остатка —
  -- предзаказ, если продавец его включил, иначе «закончился» и заказа нет.
  perform v4.take_stock(p_bot_id, o.id, 'buyer');
  update v4.offers set order_id = o.id, claimed_at = p_now where id = f.id;
  return jsonb_build_object('ok', true, 'order_id', o.id, 'order_no', o.no, 'reused', false, 'status', o.status);
end $$;

-- Возврат при отмене: ровно то, что списано по этому заказу (строки и наборы).
create or replace function v4.return_stock_on_close() returns trigger
language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  m record;
begin
  if new.kind not in ('cancelled', 'expired') then return new; end if;
  for m in
    select s.product_id, s.delta, s.external_ref,
           case when s.external_ref like 'item:%' then 'return:' || substr(s.external_ref, 6)
                else 'return:' || s.external_ref end as back_ref
    from v4.stock_moves s
    where s.bot_id = new.bot_id and s.reason = 'sale' and s.delta < 0
      and (s.external_ref in (select 'item:' || oi.id::text from v4.order_items oi
                               where oi.order_id = new.order_id and oi.bot_id = new.bot_id)
           or s.external_ref like 'bundle-sale:' || new.order_id::text || ':%')
  loop
    perform v4.move_stock(new.bot_id, m.product_id, -m.delta, 'return', m.back_ref, new.created_by);
  end loop;
  return new;
end $$;

-- Предзаказ из панели и помощника: включить с датой отправки или без, выключить.
create or replace function v4.set_preorder(
  p_bot_id uuid, p_product_id uuid, p_on boolean, p_from date default null
) returns boolean language plpgsql as $$
begin
  update v4.products
     set preorder = coalesce(p_on, false),
         preorder_from = case when coalesce(p_on, false) then p_from end
   where id = p_product_id and bot_id = p_bot_id and track_stock;
  return found;
end $$;
revoke all on function v4.set_preorder(uuid, uuid, boolean, date) from public, anon, authenticated;
grant execute on function v4.set_preorder(uuid, uuid, boolean, date) to service_role, tenant_bot;

-- Склад одного товара для карточки в чате: без чтения всего каталога.
create or replace function v4.product_stock(p_bot_id uuid, p_product_id uuid)
returns table (track_stock boolean, on_hand integer, preorder boolean, preorder_from date)
language sql stable as $$
  select p.track_stock, v4.stock_on_hand(p.bot_id, p.id), p.preorder, p.preorder_from
  from v4.products p where p.bot_id = p_bot_id and p.id = p_product_id
$$;
revoke all on function v4.product_stock(uuid, uuid) from public, anon, authenticated;
grant execute on function v4.product_stock(uuid, uuid) to service_role, tenant_bot;

drop function if exists v4.list_products(uuid, integer, integer);
create or replace function v4.list_products(
  p_bot_id uuid, p_offset integer default 0, p_limit integer default 500
)
returns table (
  id uuid, title text, kind text, status text, base_price_minor bigint,
  description text, track_stock boolean, on_hand integer, physical boolean,
  preorder boolean, preorder_from date
) language sql stable as $$
  select p.id, p.title, p.kind, p.status, p.base_price_minor, p.description, p.track_stock,
    v4.stock_on_hand(p.bot_id, p.id), p.physical, p.preorder, p.preorder_from
  from v4.products p
  where p.bot_id = p_bot_id and p.parent_id is null
  order by p.created_at, p.id
  offset greatest(coalesce(p_offset, 0), 0)
  limit least(greatest(coalesce(p_limit, 500), 1), 500)
$$;
revoke all on function v4.list_products(uuid, integer, integer) from public, anon, authenticated;
grant execute on function v4.list_products(uuid, integer, integer) to service_role, tenant_bot;

select v4.bump_schema(106);

-- Проверка (должно вернуть 106 и 2):
-- select v4.schema_version();
-- select count(*) from information_schema.columns where table_schema = 'v4'
--   and table_name = 'products' and column_name in ('preorder', 'preorder_from');
