-- v4/132: ограниченные предложения (модуль limited_offers, этап 9.13 плана 12.12;
-- перенос v3 core/offers). Акция на товар: скидка в процентах или новая цена, до
-- даты окончания и, по желанию, на N штук. Скидка — внутри v4.price_minor, то есть
-- сразу в карточке бота, предложении, заказе и проверке цены: покупатель платит
-- то, что видел (предложение с прежней ценой после конца акции — offer_stale, бот
-- показывает новое).
--  * Акция действует на товар и его варианты; из нескольких — самая щедрая.
--  * Проданное — позиции заказов с начала акции, отменённые, просроченные и
--    пробные не в счёт. Лимит — как в v3: два заказа в одну секунду могут взять
--    последнюю штуку оба (цена фиксируется в предложении).
--  * «Новая цена» — в базовой валюте; в другой валюте — та же доля от цены.
--  * Остановить — stopped_at; модуль выключен — крон останавливает действующие.
-- Денежные таблицы не меняются. Схема только v4.

create table if not exists v4.limited_offers (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null references v4.shops (bot_id),
  product_id uuid not null,
  percent integer not null check (percent between 1 and 99),
  new_price_minor bigint check (new_price_minor is null or new_price_minor >= 0),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  qty_limit integer check (qty_limit is null or qty_limit between 1 and 100000),
  title text check (title is null or length(title) <= 120),
  stopped_at timestamptz,
  created_by text not null,
  created_at timestamptz not null default now(),
  unique (bot_id, id),
  foreign key (bot_id, product_id) references v4.products (bot_id, id),
  check (ends_at > starts_at)
);
create index if not exists limited_offers_product on v4.limited_offers (bot_id, product_id, ends_at);

alter table v4.limited_offers enable row level security;
drop policy if exists tenant_isolation on v4.limited_offers;
create policy tenant_isolation on v4.limited_offers for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.limited_offers from public, anon, authenticated, tenant_bot;
grant select on v4.limited_offers to service_role, tenant_bot;

-- Сколько продано по акции: товар и его варианты, с начала акции.
create or replace function v4.limited_offer_sold(p_bot_id uuid, p_offer_id uuid)
returns integer language sql stable security invoker set search_path = v4, pg_temp as $$
  select count(*)::integer
    from v4.limited_offers lo
    join v4.order_items i on i.bot_id = lo.bot_id
    join v4.orders o on o.bot_id = i.bot_id and o.id = i.order_id
    join v4.products p on p.bot_id = i.bot_id and p.id = i.product_id
   where lo.bot_id = p_bot_id and lo.id = p_offer_id
     and (p.id = lo.product_id or p.parent_id = lo.product_id)
     and o.created_at >= lo.starts_at
     and o.status not in ('cancelled', 'expired') and not o.is_test
$$;

-- Действующая акция товара (или его основного товара): время идёт, не остановлена,
-- лимит не выбран; из нескольких — самая щедрая.
create or replace function v4.active_limited_offer(p_bot_id uuid, p_product_id uuid,
  p_now timestamptz default now())
returns setof v4.limited_offers language sql stable security invoker set search_path = v4, pg_temp as $$
  select lo.* from v4.limited_offers lo
    join v4.products p on p.bot_id = p_bot_id and p.id = p_product_id
   where lo.bot_id = p_bot_id
     and (lo.product_id = p.id or lo.product_id = p.parent_id)
     and lo.stopped_at is null and p_now >= lo.starts_at and p_now < lo.ends_at
     and (lo.qty_limit is null or v4.limited_offer_sold(p_bot_id, lo.id) < lo.qty_limit)
   order by lo.percent desc, lo.ends_at, lo.id
   limit 1
$$;

-- Цена без акции (как была в 002): своя цена в валюте или по курсу продавца.
create or replace function v4.list_price_minor(p_bot_id uuid, p_product_id uuid, p_currency text) returns bigint
language sql stable as $$
  select coalesce(
    (select pp.amount_minor from v4.product_prices pp where pp.product_id = p.id and pp.currency = p_currency),
    (select (ceil(p.base_price_minor / 100.0 * v4.rate(p_bot_id, p_currency)) * 100)::bigint)
  )
  from v4.products p where p.id = p_product_id and p.bot_id = p_bot_id
$$;

-- Цена покупателя: без акции — как раньше; с акцией — процент или доля новой цены.
create or replace function v4.price_minor(p_bot_id uuid, p_product_id uuid, p_currency text) returns bigint
language sql stable as $$
  with b as (select v4.list_price_minor(p_bot_id, p_product_id, p_currency) as amount),
  o as (
    select lo.percent, lo.new_price_minor, base.base_price_minor as of_price
      from v4.active_limited_offer(p_bot_id, p_product_id) lo
      join v4.products base on base.bot_id = p_bot_id and base.id = lo.product_id
  )
  select case
    when b.amount is null or not exists (select 1 from o) then b.amount
    when (select new_price_minor from o) is not null and (select of_price from o) > 0 then
      greatest(0, round(b.amount * least(1.0,
        (select new_price_minor from o)::numeric / (select of_price from o))))::bigint
    else greatest(0, round(b.amount * (100 - (select percent from o)) / 100.0))::bigint
  end
  from b
$$;

-- Цены товара по валютам для панели — без акции (продавец правит свою цену).
create or replace function v4.list_currency_prices(p_bot_id uuid, p_product_id uuid)
returns table (currency text, amount_minor bigint, own boolean)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select c.currency, v4.list_price_minor(p_bot_id, p_product_id, c.currency),
         exists (select 1 from v4.product_prices pp
                 where pp.bot_id = p_bot_id and pp.product_id = p_product_id
                   and pp.currency = c.currency and pp.amount_minor is not null)
  from (
    select currency from v4.fx_rates where bot_id = p_bot_id
    union
    select currency from v4.product_prices
    where bot_id = p_bot_id and product_id = p_product_id and amount_minor is not null
  ) c
  where exists (select 1 from v4.products where bot_id = p_bot_id and id = p_product_id)
  order by c.currency
$$;

-- Завести акцию. Новая цена — процент считается для бейджа (1–99), не дороже цены.
create or replace function v4.save_limited_offer(
  p_bot_id uuid, p_product_id uuid, p_percent integer, p_new_price_minor bigint,
  p_starts_at timestamptz, p_ends_at timestamptz, p_limit integer, p_title text, p_by text
) returns uuid language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  p v4.products;
  pct integer := p_percent;
  new_id uuid;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  select * into p from v4.products where bot_id = p_bot_id and id = p_product_id;
  if p.id is null then raise exception using errcode = 'P0001', message = 'v4:product_not_found'; end if;
  if p.parent_id is not null then raise exception using errcode = 'P0001', message = 'v4:bad_status'; end if;
  if p_new_price_minor is not null then
    if p.base_price_minor <= 0 or p_new_price_minor < 0 or p_new_price_minor >= p.base_price_minor then
      raise exception using errcode = 'P0001', message = 'v4:bad_status';
    end if;
    pct := least(99, greatest(1, round((1 - p_new_price_minor::numeric / p.base_price_minor) * 100)::integer));
  end if;
  if pct is null or pct < 1 or pct > 99 or p_ends_at is null
     or p_ends_at <= coalesce(p_starts_at, now()) or p_ends_at <= now() then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  if (select count(*) from v4.limited_offers where bot_id = p_bot_id
        and stopped_at is null and ends_at > now()) >= 50 then
    raise exception using errcode = 'P0001', message = 'v4:too_many';
  end if;
  insert into v4.limited_offers (bot_id, product_id, percent, new_price_minor, starts_at, ends_at,
                                 qty_limit, title, created_by)
  values (p_bot_id, p.id, pct, p_new_price_minor, coalesce(p_starts_at, now()), p_ends_at,
          p_limit, nullif(left(btrim(coalesce(p_title, '')), 120), ''), p_by)
  returning limited_offers.id into new_id;
  return new_id;
end $$;

-- Остановить акцию: один раз (условие на stopped_at). false — уже остановлена.
create or replace function v4.stop_limited_offer(p_bot_id uuid, p_id uuid)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  update v4.limited_offers set stopped_at = now()
   where bot_id = p_bot_id and id = p_id and stopped_at is null;
  return found;
end $$;

-- Модуль выключен — крон останавливает все действующие акции магазина.
create or replace function v4.stop_limited_offers(p_bot_id uuid)
returns integer language sql security definer set search_path = v4, pg_temp as $$
  with s as (
    update v4.limited_offers set stopped_at = now()
     where bot_id = p_bot_id and stopped_at is null and ends_at > now()
    returning 1)
  select count(*)::integer from s
$$;

-- Список для панели: действующие и будущие, плюс закончившиеся за 30 дней.
create or replace function v4.limited_offers_list(p_bot_id uuid, p_now timestamptz default now())
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', lo.id, 'product_id', lo.product_id, 'product_title', p.title,
      'percent', lo.percent, 'new_price_minor', lo.new_price_minor,
      'base_price_minor', p.base_price_minor, 'currency', s.base_currency,
      'starts_at', lo.starts_at, 'ends_at', lo.ends_at, 'limit', lo.qty_limit,
      'sold', v4.limited_offer_sold(p_bot_id, lo.id), 'title', lo.title,
      'stopped_at', lo.stopped_at,
      'live', lo.stopped_at is null and p_now >= lo.starts_at and p_now < lo.ends_at
              and (lo.qty_limit is null or v4.limited_offer_sold(p_bot_id, lo.id) < lo.qty_limit))
      order by lo.ends_at desc, lo.id), '[]'::jsonb)
    from v4.limited_offers lo
    join v4.products p on p.bot_id = lo.bot_id and p.id = lo.product_id
    join v4.shops s on s.bot_id = lo.bot_id
   where lo.bot_id = p_bot_id
     and coalesce(lo.stopped_at, lo.ends_at) >= p_now - interval '30 days'
$$;

-- Строка карточки покупателя: процент, конец, остаток (null — без лимита).
create or replace function v4.limited_offer_badge(p_bot_id uuid, p_product_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object('percent', lo.percent, 'ends_at', lo.ends_at,
    'left', case when lo.qty_limit is null then null
                 else lo.qty_limit - v4.limited_offer_sold(p_bot_id, lo.id) end,
    'tz', (select s.timezone from v4.shops s where s.bot_id = p_bot_id))
    from v4.active_limited_offer(p_bot_id, p_product_id) lo
$$;

revoke all on function
  v4.limited_offer_sold(uuid, uuid),
  v4.active_limited_offer(uuid, uuid, timestamptz),
  v4.list_price_minor(uuid, uuid, text),
  v4.save_limited_offer(uuid, uuid, integer, bigint, timestamptz, timestamptz, integer, text, text),
  v4.stop_limited_offer(uuid, uuid),
  v4.stop_limited_offers(uuid),
  v4.limited_offers_list(uuid, timestamptz),
  v4.limited_offer_badge(uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  v4.limited_offer_sold(uuid, uuid),
  v4.active_limited_offer(uuid, uuid, timestamptz),
  v4.list_price_minor(uuid, uuid, text),
  v4.save_limited_offer(uuid, uuid, integer, bigint, timestamptz, timestamptz, integer, text, text),
  v4.stop_limited_offer(uuid, uuid),
  v4.limited_offers_list(uuid, timestamptz),
  v4.limited_offer_badge(uuid, uuid)
  to service_role, tenant_bot;
grant execute on function v4.stop_limited_offers(uuid) to service_role;

select v4.bump_schema(132);

-- Проверка (должно вернуть 132 и 1):
-- select v4.schema_version();
-- select count(*) from information_schema.tables where table_schema = 'v4' and table_name = 'limited_offers';
