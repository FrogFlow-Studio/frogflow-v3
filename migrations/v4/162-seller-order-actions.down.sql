-- Откат 162: функции возврата, сертификата и склада как в 161, 100 и 106.
-- События «restock» остаются (журнал только дописывается), проверка видов — not valid.

drop function if exists v4.restock_order(uuid, uuid, text);
drop function if exists v4.seller_order_state(uuid, uuid);

create or replace function v4.refund(
  p_bot_id uuid, p_order_id uuid, p_amount_minor bigint, p_reason text,
  p_external_ref text, p_created_by text
) returns bigint language plpgsql as $$
declare
  o v4.orders;
  paid bigint;
  eid bigint;
  earned integer;
  bal integer;
begin
  select * into o from v4.orders where id = p_order_id and bot_id = p_bot_id for update;
  if not found then raise exception using errcode = 'P0001', message = 'v4:order_not_found'; end if;
  if coalesce(p_reason, '') = '' then raise exception using errcode = 'P0001', message = 'v4:reason_required'; end if;
  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception using errcode = 'P0001', message = 'v4:amount_not_positive';
  end if;
  select l.id into eid from v4.ledger l
  where l.bot_id = p_bot_id and l.method = 'manual' and l.external_ref = p_external_ref;
  if eid is not null then return eid; end if;

  paid := v4.order_paid_minor(o.id, o.currency);
  if p_amount_minor > paid then raise exception using errcode = 'P0001', message = 'v4:refund_exceeds_paid'; end if;

  insert into v4.ledger (bot_id, order_id, kind, amount_minor, currency, method, external_ref, note, created_by)
  values (p_bot_id, o.id, 'refund', -p_amount_minor, o.currency, 'manual', p_external_ref, p_reason, p_created_by)
  returning id into eid;
  insert into v4.order_events (bot_id, order_id, kind, detail, created_by)
  values (p_bot_id, o.id, 'refund', jsonb_build_object('entry_id', eid, 'amount_minor', p_amount_minor,
          'currency', o.currency, 'reason', p_reason), p_created_by);

  if paid - p_amount_minor < o.total_minor then
    perform 1 from v4.buyers where id = o.buyer_id and bot_id = p_bot_id for update;
    select delta into earned from v4.points where order_id = o.id and kind = 'earn';
    bal := v4.points_balance(p_bot_id, o.buyer_id);
    if earned is not null and least(earned, bal) > 0 then
      insert into v4.points (bot_id, buyer_id, order_id, kind, delta, note, created_by)
      values (p_bot_id, o.buyer_id, o.id, 'earn_reversal', -least(earned, bal), p_reason, p_created_by)
      on conflict do nothing;
    end if;
  end if;
  -- Вернули всё оплаченное — возвращаются и списанные баллы (как отмена, close_order,
  -- и как v3 при полном возврате). Один раз на заказ: points_once_per_order.
  if paid - p_amount_minor <= 0 and o.points_used > 0 then
    insert into v4.points (bot_id, buyer_id, order_id, kind, delta, note, created_by)
    values (p_bot_id, o.buyer_id, o.id, 'redeem_return', o.points_used, p_reason, p_created_by)
    on conflict do nothing;
  end if;
  return eid;
end $$;

create or replace function v4.return_gift_on_close() returns trigger
language plpgsql security definer set search_path = v4, pg_temp as $$
declare r record;
begin
  if new.kind not in ('cancelled', 'expired') then return new; end if;
  for r in
    update v4.gift_redemptions set returned_at = now()
    where bot_id = new.bot_id and order_id = new.order_id and returned_at is null
    returning code_id, amount_minor
  loop
    update v4.gift_codes set balance_minor = least(face_minor, balance_minor + r.amount_minor)
    where bot_id = new.bot_id and id = r.code_id;
    insert into v4.order_events (bot_id, order_id, kind, detail, created_by)
    values (new.bot_id, new.order_id, 'gift_returned',
            jsonb_build_object('code_id', r.code_id, 'amount_minor', r.amount_minor), 'system');
  end loop;
  return new;
end $$;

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

alter table v4.order_events drop constraint if exists order_events_kind_check;
alter table v4.order_events add constraint order_events_kind_check check (kind in (
  'created', 'payment', 'paid', 'overpaid', 'payment_on_closed', 'currency_mismatch',
  'refund', 'chargeback', 'receipt_submitted', 'receipt_accepted', 'receipt_rejected',
  'expired', 'cancelled', 'fulfilled', 'promo', 'gift', 'gift_returned', 'preorder', 'delivery',
  'points'
)) not valid;

update v4.schema_version set version = 161, updated_at = now() where id and version = 162;
