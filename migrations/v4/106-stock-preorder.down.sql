-- Откат 106: без предзаказа; claim_offer снова не списывает остаток (как в 020),
-- place_order и возврат при отмене — как в 024/029, list_products — как в 104.
-- История заказа не удаляется: если события preorder уже есть, ограничение не
-- встанет — откат делается до первых предзаказов.
drop function if exists v4.list_products(uuid, integer, integer);
create or replace function v4.list_products(

  p_bot_id uuid, p_offset integer default 0, p_limit integer default 500
)
returns table (
  id uuid, title text, kind text, status text, base_price_minor bigint,
  description text, track_stock boolean, on_hand integer, physical boolean
) language sql stable as $$
  select p.id, p.title, p.kind, p.status, p.base_price_minor, p.description, p.track_stock,
    v4.stock_on_hand(p.bot_id, p.id), p.physical
  from v4.products p
  where p.bot_id = p_bot_id and p.parent_id is null
  order by p.created_at, p.id
  offset greatest(coalesce(p_offset, 0), 0)
  limit least(greatest(coalesce(p_limit, 500), 1), 500)
$$;
revoke all on function v4.list_products(uuid, integer, integer) from public, anon, authenticated;
grant execute on function v4.list_products(uuid, integer, integer) to service_role, tenant_bot;

drop function if exists v4.set_preorder(uuid, uuid, boolean, date);
drop function if exists v4.product_stock(uuid, uuid);

create or replace function v4.return_stock_on_close() returns trigger
language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  item record;
begin
  if new.kind not in ('cancelled', 'expired') then return new; end if;
  for item in
    select oi.id, oi.product_id
    from v4.order_items oi
    join v4.products p on p.id = oi.product_id and p.bot_id = oi.bot_id
    where oi.order_id = new.order_id and oi.bot_id = new.bot_id and p.track_stock
  loop
    perform v4.move_stock(new.bot_id, item.product_id, 1, 'return', 'return:' || item.id::text, new.created_by);
  end loop;
  return new;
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
  update v4.offers set order_id = o.id, claimed_at = p_now where id = f.id;
  return jsonb_build_object('ok', true, 'order_id', o.id, 'order_no', o.no, 'reused', false, 'status', o.status);
end $$;

create or replace function v4.place_order(
  p_bot_id uuid, p_buyer_id uuid, p_country text, p_product_ids uuid[],
  p_points integer default 0, p_is_test boolean default false, p_created_by text default 'bot'
) returns v4.orders language plpgsql as $$
declare
  o v4.orders;
  item record;
begin
  o := v4.create_order(p_bot_id, p_buyer_id, p_country, p_product_ids, p_points, p_is_test, p_created_by);
  for item in select id, product_id from v4.order_items where order_id = o.id loop
    if exists (select 1 from v4.products p where p.id = item.product_id and p.track_stock) then
      perform v4.move_stock(p_bot_id, item.product_id, -1, 'sale', 'item:' || item.id::text, p_created_by);
    end if;
  end loop;
  return o;
end $$;

drop function if exists v4.take_stock(uuid, uuid, text);

alter table v4.order_events drop constraint if exists order_events_kind_check;
alter table v4.order_events add constraint order_events_kind_check check (kind in (
  'created', 'payment', 'paid', 'overpaid', 'payment_on_closed', 'currency_mismatch',
  'refund', 'chargeback', 'receipt_submitted', 'receipt_accepted', 'receipt_rejected',
  'expired', 'cancelled', 'fulfilled', 'promo', 'gift', 'gift_returned'
));

revoke update (preorder, preorder_from) on v4.products from tenant_bot;
alter table v4.products drop column if exists preorder_from;
alter table v4.products drop column if exists preorder;

update v4.schema_version set version = 105, updated_at = now() where id and version = 106;
