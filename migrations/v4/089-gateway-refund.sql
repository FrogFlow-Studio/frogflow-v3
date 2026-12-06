-- Возврат, о котором сообщил шлюз (разбор 06.12, 13.10; этап 3). Продавец вернул
-- деньги в кабинете Kaspi (ApiPay) или NOWPayments, шлюз прислал уведомление — до
-- 089 v4 его молча пропускал: заказ оставался оплаченным, доступ открытым. Теперь
-- возврат пишется в книгу ровно на сумму того платежа (не больше оплаченного),
-- доступ снимает триггер возврата (029), повтор уведомления — та же запись.
-- Платежа с таким номером в книге нет — 'unmatched' (дело продавцу решает код).
-- Строки магазинов не меняются.

create or replace function v4.gateway_refund(
  p_bot_id uuid, p_order_id uuid, p_method text, p_payment_ref text, p_by text
) returns text language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  o v4.orders;
  amount bigint;
  paid bigint;
  ref text := 'gw:' || p_method || ':' || p_payment_ref;
begin
  select * into o from v4.orders where id = p_order_id and bot_id = p_bot_id for update;
  if not found then return 'unmatched'; end if;
  if exists (select 1 from v4.ledger l
             where l.bot_id = p_bot_id and l.method = 'manual' and l.external_ref = ref) then
    return 'skipped';
  end if;
  select l.amount_minor into amount from v4.ledger l
   where l.bot_id = p_bot_id and l.order_id = o.id and l.kind = 'payment'
     and l.method = p_method and l.external_ref = p_payment_ref and l.currency = o.currency;
  if amount is null then return 'unmatched'; end if;
  paid := v4.order_paid_minor(o.id, o.currency);
  amount := least(amount, paid);
  if amount <= 0 then return 'skipped'; end if;
  perform v4.refund(p_bot_id, o.id, amount, 'Возврат через ' || p_method, ref, p_by);
  return 'refunded';
end $$;

revoke all on function v4.gateway_refund(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function v4.gateway_refund(uuid, uuid, text, text, text) to service_role, tenant_bot;

select v4.bump_schema(89);

-- Проверка (должно вернуть 89):
-- select v4.schema_version();
