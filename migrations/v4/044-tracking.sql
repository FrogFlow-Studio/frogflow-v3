-- v4/044: трек-номер отправки (перенос Б12 из v3, core/orders/tracking.ts). Опись
-- 03.12: в v4 продавец не мог прислать номер, покупатель его не получал (17
-- золотых диалогов). Продавец вводит номер или ссылку на экране «Сегодня (v4)»;
-- строка shipments и уведомление покупателю пишутся в одной транзакции.
-- «Один раз»: тот же номер второй раз не уходит (unique order_id + track_key и
-- ключ уведомления), исправленный номер — уходит. Схема только v4.

create table if not exists v4.shipments (
  id bigint generated always as identity primary key,
  bot_id uuid not null,
  order_id uuid not null,
  number text check (number is null or number ~ '^[A-Z0-9-]{6,30}$'),
  url text check (url is null or url ~ '^https://'),
  carrier text check (carrier is null or carrier in ('cdek', 'kazpost')),
  track_key text not null check (track_key <> '' and length(track_key) <= 80),
  created_by text not null,
  created_at timestamptz not null default now(),
  check (number is not null or url is not null),
  unique (order_id, track_key),
  foreign key (bot_id, order_id) references v4.orders (bot_id, id)
);
create index if not exists shipments_order on v4.shipments (order_id, id);

alter table v4.shipments enable row level security;
drop policy if exists tenant_isolation on v4.shipments;
create policy tenant_isolation on v4.shipments for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.shipments from public, anon, authenticated, tenant_bot;
grant select, insert on v4.shipments to service_role, tenant_bot;

-- 'sent' — номер записан и покупателю поставлено уведомление; 'already' — этот
-- номер по заказу уже был, второй раз не шлём. Отменённый или просроченный
-- заказ — отказ bad_status.
create or replace function v4.set_tracking(
  p_bot_id uuid, p_order_id uuid, p_number text, p_url text, p_carrier text,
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
  insert into v4.shipments (bot_id, order_id, number, url, carrier, track_key, created_by)
  values (p_bot_id, o.id, nullif(p_number, ''), nullif(p_url, ''), nullif(p_carrier, ''),
          p_key, p_created_by)
  on conflict (order_id, track_key) do nothing
  returning id into sid;
  if sid is null then return 'already'; end if;
  perform v4.notify(p_bot_id, 'buyer', 'now', 'tracking', 'tracking:' || sid, null, o.id,
    jsonb_build_object(
      'buyer_id', o.buyer_id,
      'order_no', o.no,
      'number', nullif(p_number, ''),
      'url', nullif(p_url, ''),
      'carrier', nullif(p_carrier, '')));
  return 'sent';
end $$;

-- Лист заказа: плюс последний трек-номер (продавец видит, что отправил).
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
    'tracking', (
      select jsonb_build_object('number', s.number, 'url', s.url, 'carrier', s.carrier)
      from v4.shipments s
      where s.bot_id = p_bot_id and s.order_id = p_order_id
      order by s.id desc
      limit 1))
  where exists (
    select 1 from v4.orders o where o.id = p_order_id and o.bot_id = p_bot_id)
$$;

-- Последний трек заказа для карточки покупателя («где мой заказ»); нет — null.
create or replace function v4.order_tracking(p_bot_id uuid, p_order_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object('number', s.number, 'url', s.url, 'carrier', s.carrier)
  from v4.shipments s
  where s.bot_id = p_bot_id and s.order_id = p_order_id
  order by s.id desc
  limit 1
$$;

revoke all on function
  v4.set_tracking(uuid, uuid, text, text, text, text, text),
  v4.order_tracking(uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  v4.set_tracking(uuid, uuid, text, text, text, text, text),
  v4.order_tracking(uuid, uuid)
  to service_role, tenant_bot;

-- Проверка (должна вернуть 2 и 1):
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('set_tracking', 'order_tracking');
-- select count(*) from information_schema.tables where table_schema = 'v4' and table_name = 'shipments';
