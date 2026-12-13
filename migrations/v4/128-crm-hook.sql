-- v4/128: события заказов в CRM и Google Таблицы (вебхук продавца), как в v3 (этап 9.8
-- плана 12.12, модуль crm_integration).
--
-- В v3 (core/crm/webhook) событие заказа уходит POST-запросом JSON на https-адрес
-- продавца (amoCRM, Bitrix24, Apps Script Google Таблицы, Make, Zapier) с подписью
-- HMAC-SHA256 секретом продавца; доставка через очередь, журнал последних отправок,
-- «Проверить вебхук», ручной повтор. Теперь в v4:
--  * v4.crm_hooks — адрес, секрет (наружу не отдаётся: только «задан»), события;
--  * v4.crm_deliveries — очередь и журнал: событие, номер заказа, event_id (один на
--    событие: повтор несёт тот же, CRM отбросит дубль), тело, итог. Тело хранится,
--    пока событие не доставлено: после «ок» стирается (в нём телефон и почта);
--  * триггер на v4.order_events: событие заказа (создан, чек, выдан, отклонён, статус,
--    оплата, возврат) ставится в очередь, если адрес задан и событие выбрано. Тестовые
--    заказы не уходят;
--  * crm_claim — до N событий магазина «в отправку» (условная запись статуса); зависшее
--    в отправке дольше 10 минут — «неизвестно» (могло дойти, вслепую не повторяем);
--  * crm_result — итог: 2xx/302 — доставлено; соединения не было или 4xx — повтор с
--    растущей паузой, после 5 попыток — «не доставлено»; таймаут, обрыв, 5xx —
--    «неизвестно», ждёт ручного повтора; адрес запрещён — «не доставлено»;
--  * crm_retry — ручной повтор «неизвестно»/«не доставлено» с тем же телом и event_id;
--  * crm_ping_claim — «Проверить вебхук» не чаще раза в 10 секунд, итог в журнале;
--  * crm_log — журнал без тела и секрета.
-- Денежные таблицы не меняются. Схема только v4.

create table if not exists v4.crm_hooks (
  bot_id uuid primary key references v4.shops (bot_id),
  url text not null check (url ~ '^https://' and length(url) <= 2000),
  secret text not null default '' check (length(secret) <= 200),
  events text[] not null default array['placed', 'proof', 'delivered', 'rejected', 'status', 'payment', 'refund'],
  ping_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table v4.crm_hooks enable row level security;
drop policy if exists tenant_isolation on v4.crm_hooks;
create policy tenant_isolation on v4.crm_hooks for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
-- Секрет — только через функции: прямого чтения таблицы у магазина нет.
revoke all on v4.crm_hooks from public, anon, authenticated, tenant_bot;
grant select on v4.crm_hooks to service_role;

create table if not exists v4.crm_deliveries (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null references v4.shops (bot_id),
  event text not null check (event in ('ping', 'placed', 'proof', 'delivered', 'rejected', 'status', 'payment', 'refund')),
  order_id uuid,
  order_no bigint,
  event_id uuid not null default gen_random_uuid() unique,
  dedupe_key text,
  body jsonb,
  status text not null default 'queued' check (status in ('queued', 'sending', 'retry', 'ok', 'unknown', 'dead')),
  outcome text check (outcome is null or outcome in ('ok', 'http', 'timeout', 'network', 'notSent', 'blocked')),
  http_status integer,
  attempts integer not null default 0,
  next_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (bot_id, dedupe_key)
);
create index if not exists crm_deliveries_due on v4.crm_deliveries (bot_id, next_at) where status in ('queued', 'retry');
create index if not exists crm_deliveries_log on v4.crm_deliveries (bot_id, created_at desc, id desc);
alter table v4.crm_deliveries enable row level security;
drop policy if exists tenant_isolation on v4.crm_deliveries;
create policy tenant_isolation on v4.crm_deliveries for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.crm_deliveries from public, anon, authenticated, tenant_bot;
grant select on v4.crm_deliveries to service_role;

-- Тело события: заказ плоско, позиции списком — как в v3 (crmPayload), чтобы строка ложилась в таблицу.
create or replace function v4.crm_body(p_order_id uuid, p_event text, p_event_id uuid, p_detail jsonb)
returns jsonb language sql stable security definer set search_path = v4, pg_temp as $$
  select jsonb_build_object(
    'event', 'order.' || p_event,
    'at', now(),
    'shop_id', o.bot_id,
    'event_id', p_event_id,
    'order', jsonb_build_object(
      'id', o.id,
      'number', o.no,
      'status', o.status,
      'total', round(o.total_minor / 100.0, 2),
      'total_minor', o.total_minor,
      'currency', o.currency,
      'channel', (select c.channel from v4.buyer_channels c where c.bot_id = o.bot_id and c.buyer_id = o.buyer_id
                   order by c.created_at desc, c.channel limit 1),
      'customer', b.name,
      'phone', o.fulfill_phone,
      'email', b.email,
      'country', o.country,
      'pay_kind', o.pay_kind,
      'created_at', o.created_at,
      'items', coalesce((select jsonb_agg(jsonb_build_object('name', i.title, 'qty', 1,
                          'price', round(i.price_minor / 100.0, 2)) order by i.id)
                         from v4.order_items i where i.order_id = o.id and i.bot_id = o.bot_id), '[]'::jsonb)
    ),
    'details', coalesce(p_detail, '{}'::jsonb)
  )
  from v4.orders o join v4.buyers b on b.id = o.buyer_id and b.bot_id = o.bot_id
  where o.id = p_order_id
$$;

create or replace function v4.crm_on_order_event() returns trigger
language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  h v4.crm_hooks;
  ev text;
  o v4.orders;
  eid uuid := gen_random_uuid();
begin
  ev := case new.kind
    when 'created' then 'placed'
    when 'receipt_submitted' then 'proof'
    when 'fulfilled' then 'delivered'
    when 'receipt_rejected' then 'rejected'
    when 'cancelled' then 'status'
    when 'expired' then 'status'
    when 'payment' then 'payment'
    when 'refund' then 'refund'
    else null end;
  if ev is null then return new; end if;
  select * into h from v4.crm_hooks where bot_id = new.bot_id;
  if h.bot_id is null or not (ev = any (h.events)) then return new; end if;
  select * into o from v4.orders where id = new.order_id and bot_id = new.bot_id;
  if o.id is null or o.is_test then return new; end if;
  insert into v4.crm_deliveries (bot_id, event, order_id, order_no, event_id, dedupe_key, body)
    values (new.bot_id, ev, o.id, o.no, eid, 'oe:' || new.id::text,
            v4.crm_body(o.id, ev, eid, new.detail || jsonb_build_object('kind', new.kind)))
  on conflict (bot_id, dedupe_key) do nothing;
  return new;
end $$;
drop trigger if exists crm_on_order_event on v4.order_events;
create trigger crm_on_order_event after insert on v4.order_events
  for each row execute function v4.crm_on_order_event();

create or replace function v4.crm_hook_of(p_bot_id uuid)
returns jsonb language plpgsql stable security definer set search_path = v4, pg_temp as $$
declare
  h v4.crm_hooks;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  select * into h from v4.crm_hooks where bot_id = p_bot_id;
  if h.bot_id is null then
    return jsonb_build_object('url', '', 'has_secret', false,
      'events', to_jsonb(array['placed', 'proof', 'delivered', 'rejected', 'status', 'payment', 'refund']));
  end if;
  return jsonb_build_object('url', h.url, 'has_secret', h.secret <> '', 'events', to_jsonb(h.events));
end $$;

-- Адрес, секрет (null — оставить прежний), события. Пустой адрес — интеграция выключена.
create or replace function v4.set_crm_hook(p_bot_id uuid, p_url text, p_secret text, p_events text[])
returns jsonb language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  u text := btrim(coalesce(p_url, ''));
  ev text[];
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if u = '' then
    delete from v4.crm_hooks where bot_id = p_bot_id;
    return v4.crm_hook_of(p_bot_id);
  end if;
  if u !~ '^https://' or length(u) > 2000 then
    raise exception using errcode = 'P0001', message = 'v4:crm_url';
  end if;
  if p_secret is not null and length(p_secret) > 200 then
    raise exception using errcode = 'P0001', message = 'v4:crm_url';
  end if;
  select coalesce(array_agg(distinct e order by e), array[]::text[]) into ev
    from unnest(coalesce(p_events, array[]::text[])) e
    where e in ('placed', 'proof', 'delivered', 'rejected', 'status', 'payment', 'refund');
  insert into v4.crm_hooks (bot_id, url, secret, events, updated_at)
    values (p_bot_id, u, coalesce(p_secret, ''), ev, now())
  on conflict (bot_id) do update set url = excluded.url,
    secret = coalesce(p_secret, v4.crm_hooks.secret), events = excluded.events, updated_at = now();
  return v4.crm_hook_of(p_bot_id);
end $$;

-- До p_limit событий «в отправку»; с секретом и адресом — только для крона (service_role).
create or replace function v4.crm_claim(p_bot_id uuid, p_limit integer default 10, p_now timestamptz default now())
returns table (id uuid, url text, secret text, event text, body text)
language plpgsql security definer set search_path = v4, pg_temp as $$
begin
  update v4.crm_deliveries d set status = 'unknown', outcome = 'timeout'
    where d.bot_id = p_bot_id and d.status = 'sending' and d.sent_at < p_now - interval '10 minutes';
  return query
  with due as (
    select d.id from v4.crm_deliveries d
     where d.bot_id = p_bot_id and d.status in ('queued', 'retry') and d.next_at <= p_now and d.body is not null
     order by d.next_at, d.id
     limit greatest(1, least(coalesce(p_limit, 10), 50))
     for update skip locked
  ), claimed as (
    update v4.crm_deliveries d set status = 'sending', attempts = d.attempts + 1, sent_at = p_now
      from due where d.id = due.id and d.status in ('queued', 'retry')
      returning d.id, d.event, d.body
  )
  select c.id, h.url, h.secret, c.event, c.body::text
    from claimed c join v4.crm_hooks h on h.bot_id = p_bot_id;
end $$;

-- Итог отправки. true — записан (строка была «в отправке»).
create or replace function v4.crm_result(p_bot_id uuid, p_id uuid, p_outcome text, p_status integer,
  p_now timestamptz default now())
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  d v4.crm_deliveries;
  good boolean := p_outcome = 'ok';
  again boolean := p_outcome = 'notSent' or (p_outcome = 'http' and coalesce(p_status, 0) between 400 and 499);
begin
  select * into d from v4.crm_deliveries where id = p_id and bot_id = p_bot_id;
  if d.id is null or d.status <> 'sending' then return false; end if;
  update v4.crm_deliveries set
    outcome = p_outcome,
    http_status = p_status,
    status = case
      when good then 'ok'
      when again and d.attempts < 5 then 'retry'
      when again or p_outcome = 'blocked' then 'dead'
      else 'unknown' end,
    next_at = case when again and d.attempts < 5
      then p_now + make_interval(mins => power(2, d.attempts)::integer) else d.next_at end,
    body = case when good then null else body end
  where id = p_id and status = 'sending';
  return found;
end $$;

-- Ручной повтор: тот же event_id и тело. Только «неизвестно» или «не доставлено».
create or replace function v4.crm_retry(p_bot_id uuid, p_id uuid)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  update v4.crm_deliveries set status = 'queued', next_at = now(), attempts = 0
    where id = p_id and bot_id = p_bot_id and status in ('unknown', 'dead') and body is not null;
  return found;
end $$;

-- «Проверить вебхук»: метка не чаще раза в 10 секунд; адрес и секрет — серверу.
create or replace function v4.crm_ping_claim(p_bot_id uuid, p_now timestamptz default now())
returns table (url text, secret text, event_id uuid)
language plpgsql security definer set search_path = v4, pg_temp as $$
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if not exists (select 1 from v4.crm_hooks h where h.bot_id = p_bot_id) then
    raise exception using errcode = 'P0001', message = 'v4:crm_no_hook';
  end if;
  return query
  update v4.crm_hooks h set ping_at = p_now
    where h.bot_id = p_bot_id and (h.ping_at is null or h.ping_at <= p_now - interval '10 seconds')
    returning h.url, h.secret, gen_random_uuid();
end $$;

create or replace function v4.crm_ping_log(p_bot_id uuid, p_event_id uuid, p_outcome text, p_status integer)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  insert into v4.crm_deliveries (bot_id, event, event_id, status, outcome, http_status, attempts, sent_at)
    values (p_bot_id, 'ping', p_event_id, case when p_outcome = 'ok' then 'ok' else 'dead' end,
            p_outcome, p_status, 1, now())
  on conflict (event_id) do nothing;
  return found;
end $$;

-- Журнал доставки, новые сверху: без тела, адреса и секрета.
create or replace function v4.crm_log(p_bot_id uuid, p_offset integer, p_limit integer)
returns table (id uuid, event text, order_no bigint, status text, outcome text, http_status integer,
  attempts integer, created_at timestamptz, sent_at timestamptz, can_retry boolean)
language plpgsql stable security definer set search_path = v4, pg_temp as $$
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  return query
  select d.id, d.event, d.order_no, d.status, d.outcome, d.http_status, d.attempts, d.created_at, d.sent_at,
         d.status in ('unknown', 'dead') and d.body is not null
    from v4.crm_deliveries d
   where d.bot_id = p_bot_id
   order by d.created_at desc, d.id desc
   offset greatest(0, coalesce(p_offset, 0)) limit greatest(1, least(coalesce(p_limit, 50), 200));
end $$;

revoke all on function v4.crm_body(uuid, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function v4.crm_on_order_event() from public, anon, authenticated;
revoke all on function v4.crm_hook_of(uuid) from public, anon, authenticated;
revoke all on function v4.set_crm_hook(uuid, text, text, text[]) from public, anon, authenticated;
revoke all on function v4.crm_claim(uuid, integer, timestamptz) from public, anon, authenticated;
revoke all on function v4.crm_result(uuid, uuid, text, integer, timestamptz) from public, anon, authenticated;
revoke all on function v4.crm_retry(uuid, uuid) from public, anon, authenticated;
revoke all on function v4.crm_ping_claim(uuid, timestamptz) from public, anon, authenticated;
revoke all on function v4.crm_ping_log(uuid, uuid, text, integer) from public, anon, authenticated;
revoke all on function v4.crm_log(uuid, integer, integer) from public, anon, authenticated;
grant execute on function v4.crm_hook_of(uuid) to service_role, tenant_bot;
grant execute on function v4.set_crm_hook(uuid, text, text, text[]) to service_role, tenant_bot;
grant execute on function v4.crm_retry(uuid, uuid) to service_role, tenant_bot;
grant execute on function v4.crm_ping_claim(uuid, timestamptz) to service_role, tenant_bot;
grant execute on function v4.crm_ping_log(uuid, uuid, text, integer) to service_role, tenant_bot;
grant execute on function v4.crm_log(uuid, integer, integer) to service_role, tenant_bot;
grant execute on function v4.crm_claim(uuid, integer, timestamptz) to service_role;
grant execute on function v4.crm_result(uuid, uuid, text, integer, timestamptz) to service_role;

select v4.bump_schema(128);

-- Проверка (должно вернуть 128 и 2):
-- select v4.schema_version();
-- select count(*) from information_schema.tables where table_schema = 'v4' and table_name in ('crm_hooks', 'crm_deliveries');
