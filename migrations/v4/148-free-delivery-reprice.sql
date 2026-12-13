-- v4/148: бесплатная доставка пересчитывается после промокода и баллов (вопрос 12, 13.12).
--
-- В 141 порог «бесплатно от суммы» сверялся только при выборе зоны: промокод или
-- баллы позже сумму товаров меняли, а доставка оставалась прежней — бесплатной ниже
-- порога или платной выше него. Теперь set_fulfillment запоминает на заказе цену
-- зоны в валюте заказа (delivery_zone_minor) и порог (delivery_free_at_minor), а
-- триггер на изменение скидок промокода и баллов пересчитывает доставку и сумму
-- заказа и пишет событие «delivery» в историю. Скидки меняются только до оплаты
-- (apply_promo и apply_points закрыты после денег, ссылки и чека), поэтому
-- оплаченный заказ триггер не трогает. Схема только v4.

alter table v4.orders add column if not exists delivery_zone_minor bigint
  check (delivery_zone_minor is null or delivery_zone_minor >= 0);
alter table v4.orders add column if not exists delivery_free_at_minor bigint
  check (delivery_free_at_minor is null or delivery_free_at_minor > 0);

create or replace function v4.set_fulfillment(
  p_bot_id uuid, p_order_id uuid, p_on date, p_zone text, p_address text, p_flower jsonb default null,
  p_phone text default null, p_zone_fee_minor bigint default null, p_zone_fee_currency text default null,
  p_free_from_minor bigint default null, p_free_currency text default null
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
  goods bigint;
  free_at bigint;
  is_free boolean := false;
  zone_conv bigint;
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
    zone_conv := fee;
    -- Бесплатная доставка от суммы (141): товары после баллов и промокода, без
    -- сертификата (это оплата) и без доставки, как placeOrder v3. Порог — в валюте
    -- магазина v3: совпадает с валютой заказа — как есть, базовая — курсом вверх;
    -- курса нет — порог не применяется (плата как у зоны).
    if coalesce(p_free_from_minor, 0) > 0 then
      if o.currency = coalesce(p_free_currency, base) then
        free_at := p_free_from_minor;
      elsif coalesce(p_free_currency, base) = base then
        r := v4.rate(p_bot_id, o.currency);
        if r is not null then free_at := (ceil(p_free_from_minor / 100.0 * r) * 100)::bigint; end if;
      end if;
      goods := o.subtotal_minor - o.points_discount_minor - o.promo_discount_minor;
      if free_at is not null and goods >= free_at then
        is_free := true;
        fee := 0;
        no_rate := false;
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
    total_minor = total_minor - delivery_minor + fee,
    -- 148: цена зоны и порог — чтобы промокод и баллы позже пересчитали доставку.
    delivery_zone_minor = case when no_rate or p_zone is null then null
                               else case when is_free then zone_conv else fee end end,
    delivery_free_at_minor = case when no_rate or p_zone is null then null else free_at end
  where id = o.id and bot_id = p_bot_id;
  if fee is distinct from o.delivery_minor or no_rate
     or (is_free and p_zone is distinct from o.fulfill_zone) then
    insert into v4.order_events (bot_id, order_id, kind, detail, created_by)
    values (p_bot_id, o.id, 'delivery',
            jsonb_build_object('zone', p_zone, 'amount_minor', fee, 'currency', o.currency,
                               'total_minor', o.total_minor - o.delivery_minor + fee)
            || case when no_rate
                 then jsonb_build_object('no_rate', true, 'zone_minor', p_zone_fee_minor,
                                         'zone_currency', coalesce(p_zone_fee_currency, base))
                 else '{}'::jsonb end
            || case when is_free
                 then jsonb_build_object('free', true, 'free_from_minor', free_at,
                                         'zone_minor', p_zone_fee_minor)
                 else '{}'::jsonb end,
            'buyer');
  end if;
  return true;
end $$;
revoke all on function v4.set_fulfillment(uuid, uuid, date, text, text, jsonb, text, bigint, text, bigint, text)
  from public, anon, authenticated;
grant execute on function v4.set_fulfillment(uuid, uuid, date, text, text, jsonb, text, bigint, text, bigint, text)
  to service_role, tenant_bot;


create or replace function v4.orders_reprice_delivery() returns trigger
language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  goods bigint;
  fee bigint;
begin
  if new.delivery_free_at_minor is null or new.delivery_zone_minor is null then return new; end if;
  if new.promo_discount_minor is not distinct from old.promo_discount_minor
     and new.points_discount_minor is not distinct from old.points_discount_minor then
    return new;
  end if;
  goods := new.subtotal_minor - new.points_discount_minor - new.promo_discount_minor;
  fee := case when goods >= new.delivery_free_at_minor then 0 else new.delivery_zone_minor end;
  if fee = new.delivery_minor then return new; end if;
  new.total_minor := new.total_minor - new.delivery_minor + fee;
  insert into v4.order_events (bot_id, order_id, kind, detail, created_by)
  values (new.bot_id, new.id, 'delivery',
          jsonb_build_object('zone', new.fulfill_zone, 'amount_minor', fee, 'currency', new.currency,
                             'total_minor', new.total_minor, 'repriced', true,
                             'free_from_minor', new.delivery_free_at_minor,
                             'zone_minor', new.delivery_zone_minor)
          || case when fee = 0 then jsonb_build_object('free', true) else '{}'::jsonb end,
          'system');
  new.delivery_minor := fee;
  return new;
end $$;

drop trigger if exists orders_reprice_delivery on v4.orders;
create trigger orders_reprice_delivery
  before update of promo_discount_minor, points_discount_minor on v4.orders
  for each row execute function v4.orders_reprice_delivery();

revoke all on function v4.orders_reprice_delivery() from public, anon, authenticated;

select v4.bump_schema(148);

-- Проверка (должно вернуть 148, 2 и 1):
-- select v4.schema_version();
-- select count(*) from information_schema.columns where table_schema = 'v4' and table_name = 'orders'
--   and column_name in ('delivery_zone_minor', 'delivery_free_at_minor');
-- select count(*) from pg_trigger where tgname = 'orders_reprice_delivery';
