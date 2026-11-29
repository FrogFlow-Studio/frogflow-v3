-- v4/041: оплата из карточки заказа. Способ оплаты, выбранный в оформлении,
-- живёт в заказе; карточка берёт из него реквизиты или ссылку шлюза и
-- состояние последнего чека. Решение продавца по чеку и ответ продавца по
-- делу доходят до покупателя уведомлением (тот же крон notify-now).
-- Схема только v4. Файлы 001–040 не меняем.

alter table v4.orders add column pay_kind text
  check (pay_kind in ('transfer', 'prodamus', 'apipay', 'robokassa', 'stripe', 'kaspi', 'nowpayments'));

-- Способ оплаты заказа. Только открытый заказ; закрытый не меняется.
create or replace function v4.set_pay_kind(p_bot_id uuid, p_order_id uuid, p_kind text)
returns boolean
language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  update v4.orders set pay_kind = p_kind
   where bot_id = p_bot_id and id = p_order_id and status = 'open'
     and pay_kind is distinct from p_kind;
  return found;
end $$;

-- Что показать в карточке заказа про оплату: способ, реквизиты перевода
-- (способ страны заказа, иначе общий без страны) и последний чек.
create or replace function v4.order_pay(p_bot_id uuid, p_order_id uuid)
returns jsonb
language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object(
    'kind', o.pay_kind,
    'details', (
      select m.details from v4.payment_methods m
      where m.bot_id = o.bot_id and m.active and m.kind = o.pay_kind
        and (m.country = o.country or m.country is null)
      order by (m.country is null), (m.currency <> o.currency), m.id
      limit 1),
    'receipt', (
      select jsonb_build_object('status', r.status, 'reason', r.reject_reason)
      from v4.receipts r
      where r.bot_id = o.bot_id and r.order_id = o.id
      order by r.submitted_at desc, r.id
      limit 1))
  from v4.orders o
  where o.bot_id = p_bot_id and o.id = p_order_id
$$;

-- Выбор покупателя в оформлении (язык, страна) — в его карточку. Без этого
-- заказ шёл без страны (валюта базовая, реквизиты страны не находились), а
-- уведомления — по-русски. Пустое не затирает записанное.
create or replace function v4.remember_buyer(
  p_bot_id uuid, p_buyer_id uuid, p_language text, p_country text
) returns boolean
language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  update v4.buyers set
    language = coalesce(nullif(p_language, ''), language),
    country = coalesce(nullif(p_country, ''), country)
  where bot_id = p_bot_id and id = p_buyer_id
    and (language is distinct from coalesce(nullif(p_language, ''), language)
      or country is distinct from coalesce(nullif(p_country, ''), country));
  return found;
end $$;

-- Покупатель может отменить сам ещё и только пока нет живой ссылки шлюза:
-- по ней деньги могут прийти (так же решает cancel_by_buyer из 027).
create or replace function v4.buyer_can_cancel(p_bot_id uuid, p_order_id uuid)
returns boolean
language sql stable security invoker set search_path = v4, pg_temp as $$
  select exists (
    select 1 from v4.orders o
    where o.bot_id = p_bot_id and o.id = p_order_id and o.status = 'open'
      and not exists (select 1 from v4.ledger l where l.order_id = o.id)
      and not exists (select 1 from v4.receipts r where r.order_id = o.id and r.status = 'waiting')
      and not exists (select 1 from v4.pay_links k
                      where k.bot_id = o.bot_id and k.order_id = o.id and k.expires_at > now()))
$$;

-- Решение по чеку — покупателю. Одно уведомление на чек: ключ по номеру чека.
create or replace function v4.buyer_from_receipt() returns trigger
language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  o v4.orders;
begin
  if new.kind not in ('receipt_accepted', 'receipt_rejected') then return new; end if;
  select * into o from v4.orders where id = new.order_id;
  perform v4.notify(new.bot_id, 'buyer', 'now', 'receipt_decided',
    'receipt_decided:' || (new.detail ->> 'receipt_id'), null, o.id,
    jsonb_build_object(
      'buyer_id', o.buyer_id,
      'order_no', o.no,
      'accepted', new.kind = 'receipt_accepted',
      'reason', new.detail ->> 'reason'));
  return new;
end $$;

create trigger order_events_buyer_receipt after insert on v4.order_events
  for each row execute function v4.buyer_from_receipt();

-- Ответ продавца по делу (панель или «reply:<дело> текст» в Telegram) — покупателю.
-- seller_replies (025) писала строку, но до покупателя её не довозил никто.
-- Дело без покупателя — некому, уведомления нет.
create or replace function v4.buyer_from_seller_reply() returns trigger
language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  c v4.cases;
begin
  select * into c from v4.cases where bot_id = new.bot_id and id = new.case_id;
  if c.buyer_id is null then return new; end if;
  perform v4.notify(new.bot_id, 'buyer', 'now', 'seller_reply', 'seller_reply:' || new.id,
    c.id, c.order_id, jsonb_build_object('buyer_id', c.buyer_id, 'text', new.text));
  return new;
end $$;

create trigger seller_replies_buyer after insert on v4.seller_replies
  for each row execute function v4.buyer_from_seller_reply();

revoke all on function
  v4.remember_buyer(uuid, uuid, text, text),
  v4.set_pay_kind(uuid, uuid, text),
  v4.order_pay(uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  v4.remember_buyer(uuid, uuid, text, text),
  v4.set_pay_kind(uuid, uuid, text),
  v4.order_pay(uuid, uuid)
  to service_role, tenant_bot;
grant update (pay_kind) on v4.orders to tenant_bot;
grant update (language, country) on v4.buyers to tenant_bot;

-- Проверка (должна вернуть 3 и 2):
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('set_pay_kind', 'order_pay', 'remember_buyer');
-- select count(*) from pg_trigger where tgname in ('order_events_buyer_receipt', 'seller_replies_buyer');
