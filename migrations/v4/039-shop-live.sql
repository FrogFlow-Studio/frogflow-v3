-- v4/039: магазин в чате из настоящих настроек, отмена с карточки, отправка паузы и рассылки.
-- Схема только v4. Файлы 001–038 не меняем.

-- Что нужно карточке оформления: способы оплаты по странам, страна базовой валюты
-- и есть ли у магазина физический товар (тогда спрашиваем выдачу и дату).
create or replace function v4.shop_checkout(p_bot_id uuid)
returns jsonb
language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object(
    'methods', coalesce((
      select jsonb_agg(jsonb_build_object('kind', m.kind, 'country', m.country) order by m.kind, m.country, m.id)
      from v4.payment_methods m
      where m.bot_id = p_bot_id and m.active), '[]'::jsonb),
    'home', (
      select cc.country from v4.shops s
      join v4.country_currency cc on cc.currency = s.base_currency
      where s.bot_id = p_bot_id
      order by cc.country limit 1),
    'physical', exists (
      select 1 from v4.products p
      where p.bot_id = p_bot_id and p.physical and p.status = 'active'))
$$;

-- Покупатель может отменить заказ сам: открыт, денег по нему нет и чек не ждёт проверки.
create or replace function v4.buyer_can_cancel(p_bot_id uuid, p_order_id uuid)
returns boolean
language sql stable security invoker set search_path = v4, pg_temp as $$
  select exists (
    select 1 from v4.orders o
    where o.bot_id = p_bot_id and o.id = p_order_id and o.status = 'open'
      and not exists (select 1 from v4.ledger l where l.order_id = o.id)
      and not exists (select 1 from v4.receipts r where r.order_id = o.id and r.status = 'waiting'))
$$;

-- Состояние заказа для карточки: «отменён» видно покупателю.
create or replace function v4.order_status(p_bot_id uuid, p_order_id uuid)
returns text
language sql stable security invoker set search_path = v4, pg_temp as $$
  select o.status from v4.orders o where o.bot_id = p_bot_id and o.id = p_order_id
$$;

-- Отмена покупателем. Строка заказа под замком: оплата или чек, пришедшие
-- одновременно, отмену не пропустят. Событие «cancelled» пишет close_order.
create or replace function v4.cancel_by_buyer(p_bot_id uuid, p_order_id uuid, p_created_by text)
returns boolean
language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  perform 1 from v4.orders where bot_id = p_bot_id and id = p_order_id and status = 'open' for update;
  if not found then return false; end if;
  if not v4.buyer_can_cancel(p_bot_id, p_order_id) then return false; end if;
  return v4.close_order(p_bot_id, p_order_id, 'cancelled', 'buyer', p_created_by);
end $$;

-- Переписка Zernio у канала покупателя (015 добавила столбцы, писать было некому).
-- Пустые значения не затирают записанное.
create or replace function v4.remember_conversation(
  p_bot_id uuid, p_channel text, p_external_id text, p_conversation_id text, p_account_id text
) returns boolean
language plpgsql security invoker set search_path = v4, pg_temp as $$
declare wrote integer;
begin
  update v4.buyer_channels
     set conversation_id = coalesce(nullif(p_conversation_id, ''), conversation_id),
         account_id = coalesce(nullif(p_account_id, ''), account_id)
   where bot_id = p_bot_id and channel = p_channel and external_id = p_external_id
     and (conversation_id is distinct from coalesce(nullif(p_conversation_id, ''), conversation_id)
       or account_id is distinct from coalesce(nullif(p_account_id, ''), account_id));
  get diagnostics wrote = row_count;
  return wrote = 1;
end $$;

-- Куда писать покупателю из крона: переписка, аккаунт и открыто ли окно 24 часа.
-- Instagram и WhatsApp пишут без шаблона только в течение суток после его сообщения.
create or replace function v4.chat_address(
  p_bot_id uuid, p_channel text, p_external_id text, p_now timestamptz default now()
) returns table (conversation_id text, account_id text, window_open boolean)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select c.conversation_id, c.account_id,
    case when c.channel = 'telegram' then true
         else c.last_inbound_at is not null and c.last_inbound_at > p_now - interval '24 hours' end
  from v4.buyer_channels c
  where c.bot_id = p_bot_id and c.channel = p_channel and c.external_id = p_external_id
$$;

-- Аудитория рассылки: покупатели магазина в Telegram, страницами по external_id.
create or replace function v4.broadcast_audience(p_bot_id uuid, p_after text, p_limit integer)
returns table (external_id text, language text)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select c.external_id, coalesce(b.language, 'ru')
  from v4.buyer_channels c
  join v4.buyers b on b.bot_id = c.bot_id and b.id = c.buyer_id
  where c.bot_id = p_bot_id and c.channel = 'telegram'
    and c.external_id > coalesce(p_after, '')
  order by c.external_id
  limit least(greatest(coalesce(p_limit, 200), 1), 500)
$$;

revoke all on function
  v4.shop_checkout(uuid),
  v4.order_status(uuid, uuid),
  v4.buyer_can_cancel(uuid, uuid),
  v4.cancel_by_buyer(uuid, uuid, text),
  v4.remember_conversation(uuid, text, text, text, text),
  v4.chat_address(uuid, text, text, timestamptz),
  v4.broadcast_audience(uuid, text, integer)
  from public, anon, authenticated;
grant execute on function
  v4.shop_checkout(uuid),
  v4.order_status(uuid, uuid),
  v4.buyer_can_cancel(uuid, uuid),
  v4.cancel_by_buyer(uuid, uuid, text),
  v4.remember_conversation(uuid, text, text, text, text),
  v4.chat_address(uuid, text, text, timestamptz),
  v4.broadcast_audience(uuid, text, integer)
  to service_role, tenant_bot;

-- Проверка (должна вернуть 7):
-- select count(*) from pg_proc p
--   join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in
--    ('shop_checkout', 'order_status', 'buyer_can_cancel', 'cancel_by_buyer', 'remember_conversation', 'chat_address', 'broadcast_audience');
