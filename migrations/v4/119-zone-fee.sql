-- v4/119: цена зоны доставки входит в сумму заказа (находка 12.12 вне 334).
--
-- Зоны доставки v4 берёт из общих настроек (delivery_zones v3, раздел «Зоны»), а
-- цену зоны раньше отбрасывал: покупатель выбирал платную зону и платил только за
-- товар, кнопка зоны цены не показывала. В v3 цена зоны прибавляется к заказу
-- (core/fulfillment zoneFee). Теперь:
--  * у заказа delivery_minor — плата за доставку в валюте заказа; сумма заказа =
--    товары − баллы − промокод − сертификат + доставка;
--  * set_fulfillment принимает p_zone_fee_minor и p_zone_fee_currency — цену зоны
--    (в копейках/тиынах) и её валюту (домашняя валюта v3). Совпадает с валютой
--    заказа — как есть; базовая валюта магазина — курсом продавца в валюту заказа,
--    вверх до целой единицы, как цены товаров (v4.price_minor);
--  * курса нет или валюта зоны ни базовая, ни заказа — плата не берётся, а в истории заказа событие
--    «delivery» с пометкой no_rate: продавец видит, что доставку надо взять самому;
--  * плату меняет только заказ без денег; у оплаченного смена зоны с другой ценой —
--    отказ v4:order_paid;
--  * каждое изменение платы — событие «delivery» в истории заказа с суммой.
-- Схема только v4.

alter table v4.orders add column if not exists delivery_minor bigint not null default 0
  check (delivery_minor >= 0);

alter table v4.orders drop constraint if exists orders_total_check;
alter table v4.orders add constraint orders_total_check
  check (total_minor = subtotal_minor - points_discount_minor - promo_discount_minor
                       - gift_discount_minor + delivery_minor);

alter table v4.order_events drop constraint if exists order_events_kind_check;
alter table v4.order_events add constraint order_events_kind_check check (kind in (
  'created', 'payment', 'paid', 'overpaid', 'payment_on_closed', 'currency_mismatch',
  'refund', 'chargeback', 'receipt_submitted', 'receipt_accepted', 'receipt_rejected',
  'expired', 'cancelled', 'fulfilled', 'promo', 'gift', 'gift_returned', 'preorder', 'delivery'
));

drop function if exists v4.set_fulfillment(uuid, uuid, date, text, text, jsonb, text);

-- security definer: прямого update суммы заказа у tenant_bot нет (как redeem_gift, 100);
-- чужой магазин — отказ.
create or replace function v4.set_fulfillment(
  p_bot_id uuid, p_order_id uuid, p_on date, p_zone text, p_address text, p_flower jsonb default null,
  p_phone text default null, p_zone_fee_minor bigint default null, p_zone_fee_currency text default null
) returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  tz text;
  lead integer;
  earliest date;
  o v4.orders%rowtype;
  base text;
  r numeric;
  fee bigint := 0;
  no_rate boolean := false;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  select * into o from v4.orders where id = p_order_id and bot_id = p_bot_id for update;
  if not found then return false; end if;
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
  if p_zone is not null and coalesce(p_zone_fee_minor, 0) > 0 then
    select s.base_currency into base from v4.shops s where s.bot_id = p_bot_id;
    if o.currency = coalesce(p_zone_fee_currency, base) then
      fee := p_zone_fee_minor;
    elsif coalesce(p_zone_fee_currency, base) <> base then
      no_rate := true;
    else
      r := v4.rate(p_bot_id, o.currency);
      if r is null then no_rate := true;
      else fee := (ceil(p_zone_fee_minor / 100.0 * r) * 100)::bigint;
      end if;
    end if;
  end if;
  if fee is distinct from o.delivery_minor and v4.order_paid_minor(o.id, o.currency) <> 0 then
    raise exception using errcode = 'P0001', message = 'v4:order_paid';
  end if;
  update v4.orders set
    fulfill_on = p_on,
    fulfill_zone = p_zone,
    fulfill_address = p_address,
    flower = p_flower,
    fulfill_phone = nullif(btrim(coalesce(p_phone, '')), ''),
    delivery_minor = fee,
    total_minor = total_minor - delivery_minor + fee
  where id = o.id and bot_id = p_bot_id;
  if fee is distinct from o.delivery_minor or no_rate then
    insert into v4.order_events (bot_id, order_id, kind, detail, created_by)
    values (p_bot_id, o.id, 'delivery',
            jsonb_build_object('zone', p_zone, 'amount_minor', fee, 'currency', o.currency,
                               'total_minor', o.total_minor - o.delivery_minor + fee)
            || case when no_rate
                 then jsonb_build_object('no_rate', true, 'zone_minor', p_zone_fee_minor,
                                         'zone_currency', coalesce(p_zone_fee_currency, base))
                 else '{}'::jsonb end,
            'buyer');
  end if;
  return true;
end $$;
revoke all on function v4.set_fulfillment(uuid, uuid, date, text, text, jsonb, text, bigint, text)
  from public, anon, authenticated;
grant execute on function v4.set_fulfillment(uuid, uuid, date, text, text, jsonb, text, bigint, text)
  to service_role, tenant_bot;

select v4.bump_schema(119);

-- Проверка (должно вернуть 119 и 1):
-- select v4.schema_version();
-- select count(*) from information_schema.columns
--   where table_schema = 'v4' and table_name = 'orders' and column_name = 'delivery_minor';
