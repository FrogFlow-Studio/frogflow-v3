-- Откат 119: доставка снова не входит в сумму заказа; set_fulfillment как в 103.
-- События «delivery» в истории остаются (удаления строк нет, решение 2): проверка
-- видов ставится not valid и проверяет только новые строки.

drop function if exists v4.set_fulfillment(uuid, uuid, date, text, text, jsonb, text, bigint, text);
create or replace function v4.set_fulfillment(
  p_bot_id uuid, p_order_id uuid, p_on date, p_zone text, p_address text, p_flower jsonb default null,
  p_phone text default null
) returns boolean language plpgsql as $$
declare
  tz text;
  lead integer;
  earliest date;
begin
  if p_on is not null then
    select s.timezone into tz from v4.shops s where s.bot_id = p_bot_id;
    select coalesce(max(p.lead_days), 0) into lead
    from v4.order_items oi
    join v4.products p on p.id = oi.product_id and p.bot_id = oi.bot_id
    where oi.order_id = p_order_id and oi.bot_id = p_bot_id and p.physical;
    earliest := ((now() at time zone coalesce(tz, 'Asia/Almaty'))::date + coalesce(lead, 0));
    if p_on < earliest then
      raise exception using errcode = 'P0001', message = 'v4:date_early';
    end if;
  end if;
  update v4.orders set
    fulfill_on = p_on,
    fulfill_zone = p_zone,
    fulfill_address = p_address,
    flower = p_flower,
    fulfill_phone = nullif(btrim(coalesce(p_phone, '')), '')
  where id = p_order_id and bot_id = p_bot_id;
  return found;
end $$;
revoke all on function v4.set_fulfillment(uuid, uuid, date, text, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function v4.set_fulfillment(uuid, uuid, date, text, text, jsonb, text)
  to service_role, tenant_bot;

alter table v4.order_events drop constraint if exists order_events_kind_check;
alter table v4.order_events add constraint order_events_kind_check check (kind in (
  'created', 'payment', 'paid', 'overpaid', 'payment_on_closed', 'currency_mismatch',
  'refund', 'chargeback', 'receipt_submitted', 'receipt_accepted', 'receipt_rejected',
  'expired', 'cancelled', 'fulfilled', 'promo', 'gift', 'gift_returned', 'preorder'
)) not valid;

alter table v4.orders drop constraint if exists orders_total_check;
update v4.orders set total_minor = total_minor - delivery_minor where delivery_minor > 0;
alter table v4.orders drop column if exists delivery_minor;
alter table v4.orders add constraint orders_total_check
  check (total_minor = subtotal_minor - points_discount_minor - promo_discount_minor
                       - gift_discount_minor);

update v4.schema_version set version = 118, updated_at = now() where id and version = 119;
