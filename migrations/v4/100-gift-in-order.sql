-- v4/100: сертификат уменьшает сумму заказа (находка 07.12 к разделу 18). До этого
-- redeem_gift (077) писал погашение и обнулял остаток сертификата, а сумма заказа
-- оставалась прежней: покупатель платил полностью, сертификат сгорал. Теперь:
--  * сертификат гасится только на открытый неоплаченный заказ того же покупателя
--    (без денег, живой ссылки шлюза и чека — как промокод), в валюте заказа;
--  * сумма заказа уменьшается на min(остаток, сумма), остаток сертификата — на столько же;
--  * в истории заказа событие «gift» с кодом и суммой;
--  * заказ отменён или истёк до оплаты — сертификат возвращается (событие
--    «gift_returned»), и им снова можно платить. Как в v3 (core/discounts).
-- Схема только v4. Удаления строк нет (решение 2).

alter table v4.orders add column if not exists gift_discount_minor bigint not null default 0
  check (gift_discount_minor >= 0);

alter table v4.orders drop constraint if exists orders_total_check;
alter table v4.orders add constraint orders_total_check
  check (total_minor = subtotal_minor - points_discount_minor - promo_discount_minor
                       - gift_discount_minor);

alter table v4.order_events drop constraint if exists order_events_kind_check;
alter table v4.order_events add constraint order_events_kind_check check (kind in (
  'created', 'payment', 'paid', 'overpaid', 'payment_on_closed', 'currency_mismatch',
  'refund', 'chargeback', 'receipt_submitted', 'receipt_accepted', 'receipt_rejected',
  'expired', 'cancelled', 'fulfilled', 'promo', 'gift', 'gift_returned'
));

-- Возвращённое погашение остаётся строкой с отметкой; действующее — одно на сертификат.
alter table v4.gift_redemptions add column if not exists returned_at timestamptz;
alter table v4.gift_redemptions drop constraint if exists gift_redemptions_code_id_key;
create unique index if not exists gift_redemptions_live on v4.gift_redemptions (code_id)
  where returned_at is null;

drop function if exists v4.redeem_gift(uuid, text, uuid, uuid);

-- Возвращает списанную сумму (0 — не погашено). security definer: прямого update
-- суммы заказа у tenant_bot нет; чужой магазин — отказ.
create or replace function v4.redeem_gift(
  p_bot_id uuid, p_code text, p_order_id uuid, p_buyer_id uuid,
  p_by text default 'seller', p_now timestamptz default now()
) returns bigint language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  c v4.gift_codes%rowtype;
  o v4.orders%rowtype;
  amt bigint;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  select * into c from v4.gift_codes
  where bot_id = p_bot_id and upper(code) = upper(btrim(coalesce(p_code, '')))
  for update;
  if not found or c.balance_minor <= 0 then return 0; end if;
  if c.buyer_id is not null and c.buyer_id <> p_buyer_id then return 0; end if;
  select * into o from v4.orders where bot_id = p_bot_id and id = p_order_id for update;
  if not found or o.buyer_id <> p_buyer_id or o.gift_discount_minor > 0 then return 0; end if;
  if o.currency <> c.currency then return 0; end if;
  if o.status <> 'open'
     or v4.order_paid_minor(o.id, o.currency) <> 0
     or exists (select 1 from v4.pay_links l where l.order_id = o.id and l.expires_at > p_now)
     or exists (select 1 from v4.receipts r where r.order_id = o.id
                and r.status in ('waiting', 'accepted')) then
    return 0;
  end if;
  amt := least(c.balance_minor, o.total_minor);
  if amt <= 0 then return 0; end if;
  insert into v4.gift_redemptions (bot_id, code_id, order_id, amount_minor)
  values (p_bot_id, c.id, o.id, amt)
  on conflict do nothing;
  if not found then return 0; end if;
  update v4.gift_codes set balance_minor = balance_minor - amt where id = c.id and bot_id = p_bot_id;
  update v4.orders set gift_discount_minor = amt, total_minor = total_minor - amt
  where id = o.id and bot_id = p_bot_id returning * into o;
  insert into v4.order_events (bot_id, order_id, kind, detail, created_by)
  values (p_bot_id, o.id, 'gift',
          jsonb_build_object('code', c.code, 'amount_minor', amt, 'currency', o.currency,
                             'total_minor', o.total_minor), left(coalesce(p_by, 'seller'), 120));
  return amt;
end $$;

-- Отмена или истечение неоплаченного заказа возвращает сертификат (один раз).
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

drop trigger if exists order_events_return_gift on v4.order_events;
create trigger order_events_return_gift after insert on v4.order_events
  for each row execute function v4.return_gift_on_close();

revoke all on function v4.redeem_gift(uuid, text, uuid, uuid, text, timestamptz)
  from public, anon, authenticated;
grant execute on function v4.redeem_gift(uuid, text, uuid, uuid, text, timestamptz)
  to service_role, tenant_bot;
revoke all on function v4.return_gift_on_close() from public, anon, authenticated, tenant_bot;

select v4.bump_schema(100);

-- Проверка (должно вернуть 100, 1 и 1):
-- select v4.schema_version();
-- select count(*) from information_schema.columns
--  where table_schema = 'v4' and table_name = 'orders' and column_name = 'gift_discount_minor';
-- select count(*) from pg_trigger where tgname = 'order_events_return_gift';
