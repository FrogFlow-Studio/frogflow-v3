-- Откат 121: баллы в чате. Списания (v4.points redeem) и события «points» остаются:
-- книга только дописывается (решение 2), проверка видов событий ставится not valid.

drop function if exists v4.points_settings(uuid);
drop function if exists v4.set_points_rates(uuid, numeric, numeric);
drop function if exists v4.apply_points(uuid, uuid, text, timestamptz);
drop function if exists v4.order_points(uuid, uuid, timestamptz);
drop function if exists v4.points_offer(uuid, uuid, timestamptz);

alter table v4.order_events drop constraint if exists order_events_kind_check;
alter table v4.order_events add constraint order_events_kind_check check (kind in (
  'created', 'payment', 'paid', 'overpaid', 'payment_on_closed', 'currency_mismatch',
  'refund', 'chargeback', 'receipt_submitted', 'receipt_accepted', 'receipt_rejected',
  'expired', 'cancelled', 'fulfilled', 'promo', 'gift', 'gift_returned', 'preorder', 'delivery'
)) not valid;

update v4.schema_version set version = 120, updated_at = now() where id and version = 121;
