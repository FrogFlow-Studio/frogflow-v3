-- Дыры вехи 1 (7 декабря): прибыль по валютам, наборы, отметка баллов,
-- сделка из разговора, розыгрыш, блокировка покупателя.
-- Схема только v4. Файлы 001–072 не меняются. На боевую базу этот файл
-- не ставится вместе с днём: его ставят отдельно, когда скажут.

alter table v4.orders add column if not exists bundle_id uuid;

create table if not exists v4.bundles (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null references v4.shops (bot_id),
  title text not null check (title <> ''),
  price_minor bigint not null check (price_minor >= 0),
  discount_minor bigint not null default 0 check (discount_minor >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (bot_id, id),
  check (discount_minor <= price_minor)
);

create table if not exists v4.bundle_items (
  bot_id uuid not null,
  bundle_id uuid not null,
  product_id uuid not null,
  qty integer not null check (qty > 0),
  primary key (bundle_id, product_id),
  foreign key (bot_id, bundle_id) references v4.bundles (bot_id, id),
  foreign key (bot_id, product_id) references v4.products (bot_id, id)
);

create table if not exists v4.deals (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null references v4.shops (bot_id),
  buyer_id uuid not null,
  product_id uuid not null,
  step text not null default 'new' check (step <> ''),
  open boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key (bot_id, buyer_id) references v4.buyers (bot_id, id),
  foreign key (bot_id, product_id) references v4.products (bot_id, id)
);
create unique index if not exists deals_one_open
  on v4.deals (bot_id, buyer_id, product_id) where open;

create table if not exists v4.raffles (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null references v4.shops (bot_id),
  title text not null check (title <> ''),
  require_paid boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists v4.raffle_wins (
  raffle_id uuid primary key references v4.raffles (id),
  bot_id uuid not null,
  buyer_id uuid not null,
  created_at timestamptz not null default now()
);

create table if not exists v4.buyer_blocks (
  bot_id uuid not null,
  buyer_id uuid not null,
  reason text not null check (reason <> ''),
  blocked_by text not null check (blocked_by <> ''),
  created_at timestamptz not null default now(),
  primary key (bot_id, buyer_id),
  foreign key (bot_id, buyer_id) references v4.buyers (bot_id, id)
);

create table if not exists v4.team_log (
  id bigint generated always as identity primary key,
  bot_id uuid not null,
  action text not null check (action <> ''),
  actor text not null check (actor <> ''),
  buyer_id uuid,
  detail text,
  created_at timestamptz not null default now()
);

-- Прибыль отдельно от выручки, по каждой валюте. Суммы валют здесь не складываются.
create or replace function v4.profit_by_currency(p_bot_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  with pay as (
    select currency, coalesce(sum(amount_minor), 0)::bigint as revenue
    from v4.ledger
    where bot_id = p_bot_id and book = 'sales'
      and kind in ('payment', 'legacy_unconfirmed', 'refund', 'chargeback', 'correction')
    group by currency
  ),
  cost as (
    select o.currency, coalesce(sum(p.cost_minor), 0)::bigint as cost
    from v4.orders o
    join v4.order_items oi on oi.order_id = o.id and oi.bot_id = o.bot_id
    join v4.products p on p.id = oi.product_id and p.bot_id = oi.bot_id
    where o.bot_id = p_bot_id and o.status not in ('cancelled', 'expired')
      and v4.order_paid_minor(o.id, o.currency) >= o.total_minor
      and o.total_minor > 0
    group by o.currency
  ),
  keys as (select currency from pay union select currency from cost)
  select coalesce(jsonb_agg(jsonb_build_object(
    'currency', k.currency,
    'revenue', coalesce(pay.revenue, 0),
    'cost', coalesce(cost.cost, 0),
    'profit', coalesce(pay.revenue, 0) - coalesce(cost.cost, 0)
  ) order by k.currency), '[]'::jsonb)
  from keys k
  left join pay on pay.currency = k.currency
  left join cost on cost.currency = k.currency
$$;

create or replace function v4.save_bundle(
  p_bot_id uuid, p_title text, p_price_minor bigint, p_discount_minor bigint,
  p_currency text, p_items jsonb
) returns uuid language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  bid uuid;
  item jsonb;
begin
  if p_discount_minor < 0 or p_discount_minor > p_price_minor then
    raise exception using errcode = 'P0001', message = 'v4:bundle_price';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 then
    raise exception using errcode = 'P0001', message = 'v4:bundle_empty';
  end if;
  insert into v4.bundles (bot_id, title, price_minor, discount_minor, currency)
  values (p_bot_id, p_title, p_price_minor, p_discount_minor, p_currency)
  returning id into bid;
  for item in select value from jsonb_array_elements(p_items) loop
    insert into v4.bundle_items (bot_id, bundle_id, product_id, qty)
    values (p_bot_id, bid, (item->>'product_id')::uuid, (item->>'qty')::int);
  end loop;
  return bid;
end $$;

-- Один заказ на весь набор. Повторное «Купить» возвращает тот же заказ.
create or replace function v4.buy_bundle(
  p_bot_id uuid, p_buyer_id uuid, p_bundle_id uuid, p_created_by text default 'bot'
) returns uuid language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  b v4.bundles;
  existing uuid;
  o_id uuid;
  n bigint;
  item record;
begin
  select * into b from v4.bundles where id = p_bundle_id and bot_id = p_bot_id and active;
  if not found then raise exception using errcode = 'P0001', message = 'v4:bundle_not_found'; end if;
  select id into existing from v4.orders
   where bot_id = p_bot_id and buyer_id = p_buyer_id and bundle_id = p_bundle_id
     and status not in ('cancelled', 'expired')
   order by created_at, id limit 1;
  if existing is not null then return existing; end if;

  insert into v4.order_counters as c (bot_id, last_no) values (p_bot_id, 1)
    on conflict (bot_id) do update set last_no = c.last_no + 1
    returning last_no into n;
  insert into v4.orders (
    bot_id, no, buyer_id, currency, subtotal_minor, points_used, points_discount_minor,
    promo_discount_minor, total_minor, created_by, bundle_id
  ) values (
    p_bot_id, n, p_buyer_id, b.currency, b.price_minor, 0, 0,
    b.discount_minor, b.price_minor - b.discount_minor, p_created_by, b.id
  ) returning id into o_id;

  for item in
    select bi.product_id, bi.qty, p.title
    from v4.bundle_items bi
    join v4.products p on p.id = bi.product_id and p.bot_id = bi.bot_id
    where bi.bundle_id = b.id and bi.bot_id = p_bot_id
  loop
    insert into v4.order_items (bot_id, order_id, product_id, title, price_minor)
    values (p_bot_id, o_id, item.product_id, item.title, 0);
    insert into v4.stock_moves (bot_id, product_id, delta, reason, external_ref, created_by)
    values (
      p_bot_id, item.product_id, -item.qty, 'sale',
      'bundle-sale:' || o_id::text || ':' || item.product_id::text, p_created_by
    );
  end loop;
  insert into v4.order_events (bot_id, order_id, kind, detail, created_by)
  values (p_bot_id, o_id, 'created', jsonb_build_object('bundle_id', b.id), p_created_by);
  return o_id;
end $$;

-- Отмена возвращает остаток каждой вещи один раз. Повтор отмены вторую штуку не кладёт.
create or replace function v4.cancel_bundle(p_bot_id uuid, p_order_id uuid, p_by text)
returns boolean language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  item record;
begin
  update v4.orders set status = 'cancelled', close_reason = 'bundle', closed_at = now()
   where id = p_order_id and bot_id = p_bot_id and bundle_id is not null and status = 'open';
  for item in
    select bi.product_id, bi.qty
    from v4.orders o
    join v4.bundle_items bi on bi.bundle_id = o.bundle_id and bi.bot_id = o.bot_id
    where o.id = p_order_id and o.bot_id = p_bot_id
  loop
    insert into v4.stock_moves (bot_id, product_id, delta, reason, external_ref, created_by)
    values (
      p_bot_id, item.product_id, item.qty, 'receipt',
      'bundle-return:' || p_order_id::text || ':' || item.product_id::text, p_by
    )
    on conflict (bot_id, external_ref) do nothing;
  end loop;
  return true;
end $$;

-- Баллы за оплаченный заказ: одна прибавка на заказ. Повтор того же заказа — 0.
-- Само поле v1 (loyalty_points) эта функция не переписывает: вызывающий прибавляет delta.
create or replace function v4.earn_order_points(
  p_bot_id uuid, p_order_id uuid, p_delta integer, p_by text
) returns integer language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  o v4.orders;
begin
  if p_delta is null or p_delta <= 0 then return 0; end if;
  select * into o from v4.orders where id = p_order_id and bot_id = p_bot_id;
  if not found then return 0; end if;
  if o.status in ('cancelled', 'expired') then return 0; end if;
  if v4.order_paid_minor(o.id, o.currency) < o.total_minor then return 0; end if;
  begin
    insert into v4.points (bot_id, buyer_id, order_id, kind, delta, created_by)
    values (p_bot_id, o.buyer_id, o.id, 'earn', p_delta, p_by);
  exception when unique_violation then
    return 0;
  end;
  return p_delta;
end $$;

create or replace function v4.open_deal(
  p_bot_id uuid, p_buyer_id uuid, p_product_id uuid
) returns uuid language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  did uuid;
begin
  select id into did from v4.deals
   where bot_id = p_bot_id and buyer_id = p_buyer_id and product_id = p_product_id and open
   limit 1;
  if did is not null then return did; end if;
  begin
    insert into v4.deals (bot_id, buyer_id, product_id) values (p_bot_id, p_buyer_id, p_product_id)
    returning id into did;
  exception when unique_violation then
    select id into did from v4.deals
     where bot_id = p_bot_id and buyer_id = p_buyer_id and product_id = p_product_id and open
     limit 1;
  end;
  return did;
end $$;

create or replace function v4.list_deals(p_bot_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'buyer_id', buyer_id, 'product_id', product_id, 'step', step, 'open', open
  ) order by created_at, id), '[]'::jsonb)
  from v4.deals where bot_id = p_bot_id
$$;

create or replace function v4.move_deal(p_bot_id uuid, p_deal_id uuid, p_step text)
returns text language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  if p_step is null or p_step = '' then
    raise exception using errcode = 'P0001', message = 'v4:deal_step';
  end if;
  update v4.deals set step = p_step where id = p_deal_id and bot_id = p_bot_id and open;
  if not found then return null; end if;
  return p_step;
end $$;

-- Один победитель. Повтор возвращает null: сообщение уже ушло. Магазина нет в v4 — null.
create or replace function v4.draw_raffle(p_bot_id uuid, p_raffle_id uuid)
returns uuid language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  r v4.raffles;
  winner uuid;
begin
  if not exists (select 1 from v4.shops where bot_id = p_bot_id) then return null; end if;
  select * into r from v4.raffles where id = p_raffle_id and bot_id = p_bot_id;
  if not found then return null; end if;
  if exists (select 1 from v4.raffle_wins where raffle_id = r.id) then return null; end if;
  select o.buyer_id into winner
  from v4.orders o
  where o.bot_id = p_bot_id
    and o.status not in ('cancelled', 'expired')
    and (not r.require_paid or v4.order_paid_minor(o.id, o.currency) >= o.total_minor)
  order by o.created_at, o.id
  limit 1;
  if winner is null then return null; end if;
  insert into v4.raffle_wins (raffle_id, bot_id, buyer_id) values (r.id, p_bot_id, winner);
  return winner;
end $$;

create or replace function v4.block_buyer(
  p_bot_id uuid, p_buyer_id uuid, p_reason text, p_by text
) returns void language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  insert into v4.buyer_blocks (bot_id, buyer_id, reason, blocked_by)
  values (p_bot_id, p_buyer_id, p_reason, p_by)
  on conflict (bot_id, buyer_id) do update
    set reason = excluded.reason, blocked_by = excluded.blocked_by;
  insert into v4.team_log (bot_id, action, actor, buyer_id, detail)
  values (p_bot_id, 'block', p_by, p_buyer_id, p_reason);
end $$;

create or replace function v4.unblock_buyer(p_bot_id uuid, p_buyer_id uuid, p_by text)
returns void language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  delete from v4.buyer_blocks where bot_id = p_bot_id and buyer_id = p_buyer_id;
  insert into v4.team_log (bot_id, action, actor, buyer_id, detail)
  values (p_bot_id, 'unblock', p_by, p_buyer_id, null);
end $$;

create or replace function v4.buyer_block(p_bot_id uuid, p_buyer_id uuid)
returns text language sql stable security invoker set search_path = v4, pg_temp as $$
  select reason from v4.buyer_blocks where bot_id = p_bot_id and buyer_id = p_buyer_id
$$;

do $$
declare t text;
begin
  foreach t in array array[
    'bundles', 'bundle_items', 'deals', 'raffles', 'raffle_wins', 'buyer_blocks', 'team_log'
  ] loop
    execute format('alter table v4.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on v4.%I', t);
    execute format(
      'create policy tenant_isolation on v4.%I for all to tenant_bot using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id())',
      t
    );
    execute format('revoke all on v4.%I from public, anon, authenticated, tenant_bot', t);
    execute format('grant select, insert, update, delete on v4.%I to service_role, tenant_bot', t);
  end loop;
end $$;

revoke all on function v4.profit_by_currency(uuid) from public, anon, authenticated;
revoke all on function v4.save_bundle(uuid, text, bigint, bigint, text, jsonb) from public, anon, authenticated;
revoke all on function v4.buy_bundle(uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function v4.cancel_bundle(uuid, uuid, text) from public, anon, authenticated;
revoke all on function v4.earn_order_points(uuid, uuid, integer, text) from public, anon, authenticated;
revoke all on function v4.open_deal(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function v4.list_deals(uuid) from public, anon, authenticated;
revoke all on function v4.move_deal(uuid, uuid, text) from public, anon, authenticated;
revoke all on function v4.draw_raffle(uuid, uuid) from public, anon, authenticated;
revoke all on function v4.block_buyer(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function v4.unblock_buyer(uuid, uuid, text) from public, anon, authenticated;
revoke all on function v4.buyer_block(uuid, uuid) from public, anon, authenticated;

grant execute on function v4.profit_by_currency(uuid) to service_role, tenant_bot;
grant execute on function v4.save_bundle(uuid, text, bigint, bigint, text, jsonb) to service_role, tenant_bot;
grant execute on function v4.buy_bundle(uuid, uuid, uuid, text) to service_role, tenant_bot;
grant execute on function v4.cancel_bundle(uuid, uuid, text) to service_role, tenant_bot;
grant execute on function v4.earn_order_points(uuid, uuid, integer, text) to service_role, tenant_bot;
grant execute on function v4.open_deal(uuid, uuid, uuid) to service_role, tenant_bot;
grant execute on function v4.list_deals(uuid) to service_role, tenant_bot;
grant execute on function v4.move_deal(uuid, uuid, text) to service_role, tenant_bot;
grant execute on function v4.draw_raffle(uuid, uuid) to service_role, tenant_bot;
grant execute on function v4.block_buyer(uuid, uuid, text, text) to service_role, tenant_bot;
grant execute on function v4.unblock_buyer(uuid, uuid, text) to service_role, tenant_bot;
grant execute on function v4.buyer_block(uuid, uuid) to service_role, tenant_bot;

-- Проверка (должна вернуть 6):
-- select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
--  where n.nspname = 'v4' and c.relname in
--    ('bundles','bundle_items','deals','raffles','raffle_wins','buyer_blocks');
