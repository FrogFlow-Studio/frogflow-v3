-- Откат 100: сертификат снова не трогает сумму заказа (тело 077). Возвращённые
-- погашения остаются строками; скидка сертификата в заказе снимается.
drop trigger if exists order_events_return_gift on v4.order_events;
drop function if exists v4.return_gift_on_close();
drop function if exists v4.redeem_gift(uuid, text, uuid, uuid, text, timestamptz);

create or replace function v4.redeem_gift(
  p_bot_id uuid, p_code text, p_order_id uuid, p_buyer_id uuid
) returns bigint language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  c v4.gift_codes%rowtype;
  wrote integer;
begin
  select * into c from v4.gift_codes
  where bot_id = p_bot_id and code = p_code
  for update;
  if not found or c.balance_minor <= 0 then return 0; end if;
  if c.buyer_id is not null and c.buyer_id <> p_buyer_id then return 0; end if;
  insert into v4.gift_redemptions (bot_id, code_id, order_id, amount_minor)
  values (p_bot_id, c.id, p_order_id, c.balance_minor)
  on conflict (code_id) do nothing;
  get diagnostics wrote = row_count;
  if wrote <> 1 then return 0; end if;
  update v4.gift_codes set balance_minor = 0 where id = c.id and bot_id = p_bot_id;
  return c.balance_minor;
end $$;


revoke all on function v4.redeem_gift(uuid, text, uuid, uuid) from public, anon, authenticated;
grant execute on function v4.redeem_gift(uuid, text, uuid, uuid) to service_role, tenant_bot;

-- Строгий unique (code_id) не встанет, если сертификат после возврата погашен ещё
-- раз: тогда откат остановится здесь, и такие строки решает оператор руками
-- (удалять строки погашений нельзя, решение 2).
drop index if exists v4.gift_redemptions_live;
alter table v4.gift_redemptions drop column if exists returned_at;
alter table v4.gift_redemptions add constraint gift_redemptions_code_id_key unique (code_id);

alter table v4.order_events drop constraint if exists order_events_kind_check;
alter table v4.order_events add constraint order_events_kind_check check (kind in (
  'created', 'payment', 'paid', 'overpaid', 'payment_on_closed', 'currency_mismatch',
  'refund', 'chargeback', 'receipt_submitted', 'receipt_accepted', 'receipt_rejected',
  'expired', 'cancelled', 'fulfilled', 'promo'
));

alter table v4.orders drop constraint if exists orders_total_check;
update v4.orders set total_minor = total_minor + gift_discount_minor where gift_discount_minor > 0;
alter table v4.orders drop column if exists gift_discount_minor;
alter table v4.orders add constraint orders_total_check
  check (total_minor = subtotal_minor - points_discount_minor - promo_discount_minor);

update v4.schema_version set version = 99, updated_at = now() where id and version = 100;
