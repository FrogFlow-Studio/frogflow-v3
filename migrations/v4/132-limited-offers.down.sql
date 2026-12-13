-- Откат 132: ограниченные предложения. Цена снова без акций (как в 002 и 094).
create or replace function v4.price_minor(p_bot_id uuid, p_product_id uuid, p_currency text) returns bigint
language sql stable as $$
  select coalesce(
    (select pp.amount_minor from v4.product_prices pp where pp.product_id = p.id and pp.currency = p_currency),
    (select (ceil(p.base_price_minor / 100.0 * v4.rate(p_bot_id, p_currency)) * 100)::bigint)
  )
  from v4.products p where p.id = p_product_id and p.bot_id = p_bot_id
$$;

create or replace function v4.list_currency_prices(p_bot_id uuid, p_product_id uuid)
returns table (currency text, amount_minor bigint, own boolean)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select c.currency, v4.price_minor(p_bot_id, p_product_id, c.currency),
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

drop function if exists v4.limited_offer_badge(uuid, uuid);
drop function if exists v4.limited_offers_list(uuid, timestamptz);
drop function if exists v4.stop_limited_offers(uuid);
drop function if exists v4.stop_limited_offer(uuid, uuid);
drop function if exists v4.save_limited_offer(uuid, uuid, integer, bigint, timestamptz, timestamptz, integer, text, text);
drop function if exists v4.list_price_minor(uuid, uuid, text);
drop function if exists v4.active_limited_offer(uuid, uuid, timestamptz);
drop function if exists v4.limited_offer_sold(uuid, uuid);
drop table if exists v4.limited_offers;

update v4.schema_version set version = 131, updated_at = now() where id and version = 132;
