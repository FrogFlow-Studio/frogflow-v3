-- Своя цена товара в другой валюте из панели (разбор 06.12, 22.16). Таблица
-- v4.product_prices (002) была, но заполнял её только перенос: продавец не мог
-- поставить «в рублях — 990» руками, цена шла только по курсу. Теперь:
-- set_currency_price(товар, валюта, сумма) — своя цена; сумма null — снова по
-- курсу. Валюта — из справочника стран, не основная валюта магазина (основная —
-- это сама цена товара).
--
-- Решение 2 (002): delete нет ни у кого из ролей приложения. Поэтому «убрать
-- свою цену» — это строка с amount_minor = null: price_minor (002) берёт
-- coalesce(своя, по курсу), и null из своей цены уводит к курсу без правок.

alter table v4.product_prices alter column amount_minor drop not null;

create or replace function v4.set_currency_price(
  p_bot_id uuid, p_product_id uuid, p_currency text, p_amount_minor bigint
) returns boolean language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  if not exists (select 1 from v4.products where bot_id = p_bot_id and id = p_product_id) then
    raise exception using errcode = 'P0001', message = 'v4:product_not_found';
  end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$'
     or not exists (select 1 from v4.country_currency where currency = p_currency)
     or p_currency = (select base_currency from v4.shops where bot_id = p_bot_id)
     or (p_amount_minor is not null and (p_amount_minor < 0 or p_amount_minor > 100000000000)) then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  insert into v4.product_prices (bot_id, product_id, currency, amount_minor)
  values (p_bot_id, p_product_id, p_currency, p_amount_minor)
  on conflict (product_id, currency) do update set amount_minor = excluded.amount_minor;
  return true;
end $$;

-- Цены товара по валютам для панели: своя (own = true) или по курсу продавца.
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

revoke all on function
  v4.set_currency_price(uuid, uuid, text, bigint),
  v4.list_currency_prices(uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  v4.set_currency_price(uuid, uuid, text, bigint),
  v4.list_currency_prices(uuid, uuid)
  to service_role, tenant_bot;

select v4.bump_schema(94);

-- Проверка (должно вернуть 94 и 2):
-- select v4.schema_version();
-- select count(*) from pg_proc where proname in ('set_currency_price', 'list_currency_prices') and pronamespace = 'v4'::regnamespace;
