-- Откат 047: функции и таблицы промокодов, колонка скидки заказа, прежние проверки.
drop function if exists v4.set_promo_active(uuid, bigint, boolean);
drop function if exists v4.create_promo(uuid, text, text, bigint, text, integer, boolean, timestamptz, text);
drop function if exists v4.promo_list(uuid);
drop function if exists v4.order_promo(uuid, uuid, timestamptz);
drop function if exists v4.apply_promo(uuid, uuid, text, text, timestamptz);
drop function if exists v4.promo_used(bigint, uuid);
drop table if exists v4.promo_uses;
drop table if exists v4.promo_codes;
delete from v4.order_events where kind = 'promo';
alter table v4.order_events drop constraint if exists order_events_kind_check;
alter table v4.order_events add constraint order_events_kind_check check (kind in (
  'created', 'payment', 'paid', 'overpaid', 'payment_on_closed', 'currency_mismatch',
  'refund', 'chargeback', 'receipt_submitted', 'receipt_accepted', 'receipt_rejected',
  'expired', 'cancelled', 'fulfilled'
));
alter table v4.orders drop constraint if exists orders_total_check;
update v4.orders set total_minor = total_minor + promo_discount_minor where promo_discount_minor > 0;
alter table v4.orders drop column if exists promo_discount_minor;
alter table v4.orders add constraint orders_check_total
  check (total_minor = subtotal_minor - points_discount_minor);
