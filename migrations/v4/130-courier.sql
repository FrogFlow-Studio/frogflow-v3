-- v4/130: курьер по заказу (модуль courier, этап 9.11; перенос из v3
-- core/fulfillment/courier.ts). Продавец вызывает курьера в приложении службы
-- (Яндекс Доставка, inDrive, свой курьер, другая служба) и передаёт заказ в
-- карточке: служба, ссылка на отслеживание (https), телефон курьера. Покупатель
-- получает сообщение в своём канале; «где мой заказ» и лист заказа показывают
-- последнюю передачу. Своей таблицы нет: строка v4.shipments с полем provider —
-- как и трек-номер, действует последняя (курьера можно сменить).
-- «Один раз» держит база, как в 044: та же служба, ссылка и телефон второй раз
-- покупателю не уходят (unique order_id + track_key), исправленные — уходят.

alter table v4.shipments
  add column if not exists provider text
    check (provider is null or provider in ('yandex', 'indrive', 'own', 'other')),
  add column if not exists courier_phone text
    check (courier_phone is null or courier_phone ~ '^[+0-9][0-9 ()-]{4,19}$');

-- Передача курьеру может быть без ссылки и номера: хватает службы.
alter table v4.shipments drop constraint if exists shipments_check;
alter table v4.shipments drop constraint if exists shipments_has_target;
alter table v4.shipments add constraint shipments_has_target
  check (number is not null or url is not null or provider is not null);

-- 'sent' — передача записана, покупателю поставлено уведомление; 'already' —
-- то же самое по заказу уже было. Отменённый или просроченный заказ — bad_status.
create or replace function v4.set_courier(
  p_bot_id uuid, p_order_id uuid, p_provider text, p_url text, p_phone text,
  p_key text, p_created_by text
) returns text language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  o v4.orders;
  sid bigint;
begin
  select * into o from v4.orders where id = p_order_id and bot_id = p_bot_id for update;
  if not found then raise exception using errcode = 'P0001', message = 'v4:order_not_found'; end if;
  if o.status in ('cancelled', 'expired') then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  insert into v4.shipments (bot_id, order_id, url, provider, courier_phone, track_key, created_by)
  values (p_bot_id, o.id, nullif(p_url, ''), p_provider, nullif(p_phone, ''),
          p_key, p_created_by)
  on conflict (order_id, track_key) do nothing
  returning id into sid;
  if sid is null then return 'already'; end if;
  perform v4.notify(p_bot_id, 'buyer', 'now', 'tracking', 'tracking:' || sid, null, o.id,
    jsonb_build_object(
      'buyer_id', o.buyer_id,
      'order_no', o.no,
      'url', nullif(p_url, ''),
      'provider', p_provider,
      'phone', nullif(p_phone, '')));
  return 'sent';
end $$;

-- Лист заказа и «где мой заказ»: последняя отправка, теперь и курьер.
create or replace function v4.order_sheet(p_bot_id uuid, p_order_id uuid)
returns jsonb language sql stable as $$
  select jsonb_build_object(
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
          'kind', e.kind, 'by', e.created_by, 'at', e.created_at)
        order by e.id)
      from v4.order_events e
      where e.bot_id = p_bot_id and e.order_id = p_order_id), '[]'::jsonb),
    'receipt', (
      select jsonb_build_object(
        'fingerprint', r.fingerprint, 'status', r.status, 'path', r.storage_path)
      from v4.receipts r
      where r.bot_id = p_bot_id and r.order_id = p_order_id
      order by r.submitted_at desc, r.id desc
      limit 1),
    'step', v4.order_step(p_bot_id, p_order_id),
    'tracking', v4.order_tracking(p_bot_id, p_order_id))
  where exists (
    select 1 from v4.orders o where o.id = p_order_id and o.bot_id = p_bot_id)
$$;

create or replace function v4.order_tracking(p_bot_id uuid, p_order_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'number', s.number, 'url', s.url, 'carrier', s.carrier,
    'provider', s.provider, 'phone', s.courier_phone))
  from v4.shipments s
  where s.bot_id = p_bot_id and s.order_id = p_order_id
  order by s.id desc
  limit 1
$$;

revoke all on function v4.set_courier(uuid, uuid, text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function v4.set_courier(uuid, uuid, text, text, text, text, text)
  to service_role, tenant_bot;

select v4.bump_schema(130);

-- Проверка (должно вернуть 130 и 1 и 2):
-- select v4.schema_version();
-- select count(*) from pg_proc where proname = 'set_courier';
-- select count(*) from information_schema.columns
--  where table_schema = 'v4' and table_name = 'shipments' and column_name in ('provider', 'courier_phone');
