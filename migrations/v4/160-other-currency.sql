-- 160: перенос товаров v3 не в основной валюте магазина (разбор 06.12, дыра 6).
--
-- v4.copy_from_public (107) переносит только товары и тарифы VIP в валюте магазина:
-- остальные оставались в v3 и попадали в отчёт «не перенесено». В v3 у товара своя
-- валюта; в v4 у товара цена в основной валюте и свои цены в других валютах.
--
-- v4.copy_other_currency(p_bot_id, p_usd_rates) переносит такой товар (и его варианты,
-- и тариф VIP — клубом) с ценой в основной валюте по курсу на день переезда, вверх до
-- целой единицы, и своей ценой в валюте товара — ровно как в v3. Курс — тот же, что у
-- витрины v3 (единиц валюты за 1 USD: src/core/pricing/pricing.ts fxRates), передаёт
-- операция переезда. Товар без курса не переносится и остаётся в отчёте.
-- Вызывается после copy_from_public; повторный copy_from_public по уже созданным
-- товарам дописывает фото, склад, файлы, цены стран, категории и доступы (повтор
-- безопасен). Курсы магазина v4 (fx_rates) не меняются: их ставит продавец.
--
-- Схема public не меняется: public только читается.

create or replace function v4.usd_factor(p_usd_rates jsonb, p_from text, p_to text) returns numeric
language sql immutable as $$
  -- Сколько единиц p_to в одной единице p_from; null — курса нет.
  select case
    when p_from = p_to then 1::numeric
    when jsonb_typeof(p_usd_rates -> p_from) = 'number' and jsonb_typeof(p_usd_rates -> p_to) = 'number'
      and (p_usd_rates ->> p_from)::numeric > 0 and (p_usd_rates ->> p_to)::numeric > 0
      then (p_usd_rates ->> p_to)::numeric / (p_usd_rates ->> p_from)::numeric
  end;
$$;

create or replace function v4.copy_other_currency(p_bot_id uuid, p_usd_rates jsonb) returns jsonb
language plpgsql as $$
declare
  cur text;
  rates jsonb := coalesce(p_usd_rates, '{}'::jsonb);
  n_products integer;
  n_variants integer;
  n_clubs integer;
  n_prices integer;
begin
  select base_currency into cur from v4.shops where bot_id = p_bot_id;
  if cur is null then raise exception 'v4:not_found'; end if;

  with src as (
    select p.*, upper(coalesce(nullif(p.currency, ''), 'KZT')) as c,
      v4.usd_factor(rates, upper(coalesce(nullif(p.currency, ''), 'KZT')), cur) as f
    from public.products p
    where p.bot_id = p_bot_id and upper(coalesce(nullif(p.currency, ''), 'KZT')) <> cur
      and upper(coalesce(nullif(p.currency, ''), 'KZT')) ~ '^[A-Z]{3}$'
  ), ins as (
    insert into v4.products (id, bot_id, title, kind, status, archived_at, base_price_minor, created_at,
                             description, photo_paths, physical, track_stock)
    select p.id, p_bot_id, p.name, 'file',
      case when p.is_active then 'active' else 'archived' end,
      case when p.is_active then null else now() end,
      (ceil(coalesce(p.price, 0) * p.f) * 100)::bigint, p.created_at,
      left(nullif(btrim(coalesce(p.description, '')), ''), 4000),
      coalesce(array(select i.image_path from public.product_images i
                     where i.bot_id = p_bot_id and i.product_id = p.id and coalesce(i.image_path, '') <> ''
                     order by i.sort_order nulls last, i.created_at, i.id), '{}'),
      coalesce(p.fulfillment_kind = 'physical', false) or p.stock_quantity is not null
        or coalesce((select b.vertical from public.bots b where b.id = p_bot_id) = 'flowers', false),
      p.stock_quantity is not null
    from src p
    where p.f is not null
    on conflict (id) do nothing
    returning 1
  ) select count(*) into n_products from ins;

  -- Варианты перенесённых так товаров: цена по тому же курсу.
  with ins as (
    insert into v4.products (id, bot_id, parent_id, title, variant_label, kind, status, archived_at, base_price_minor)
    select v.id, p_bot_id, v.product_id, vp.title, v.name, 'file', vp.status, vp.archived_at,
      (ceil(coalesce(v.price, 0) * v4.usd_factor(rates, upper(coalesce(nullif(pp.currency, ''), 'KZT')), cur)) * 100)::bigint
    from public.product_variants v
    join public.products pp on pp.bot_id = p_bot_id and pp.id = v.product_id
    join v4.products vp on vp.bot_id = p_bot_id and vp.id = v.product_id
    where v.bot_id = p_bot_id and coalesce(btrim(v.name), '') <> ''
      and upper(coalesce(nullif(pp.currency, ''), 'KZT')) <> cur
      and v4.usd_factor(rates, upper(coalesce(nullif(pp.currency, ''), 'KZT')), cur) is not null
    on conflict (id) do nothing
    returning 1
  ) select count(*) into n_variants from ins;

  -- Тарифы VIP в другой валюте — клуб, как в 107.
  with ins as (
    insert into v4.products (id, bot_id, title, kind, status, archived_at, base_price_minor, term)
    select t.id, p_bot_id, t.name, 'club',
      case when t.is_active then 'active' else 'archived' end,
      case when t.is_active then null else now() end,
      (ceil(coalesce(t.price, 0) * v4.usd_factor(rates, upper(coalesce(nullif(t.currency, ''), 'KZT')), cur)) * 100)::bigint,
      coalesce(make_interval(mins => t.duration_minutes), make_interval(days => t.duration_days))
    from public.vip_tariffs t
    where t.bot_id = p_bot_id and upper(coalesce(nullif(t.currency, ''), 'KZT')) <> cur
      and coalesce(t.duration_minutes, t.duration_days, 0) > 0
      and v4.usd_factor(rates, upper(coalesce(nullif(t.currency, ''), 'KZT')), cur) is not null
    on conflict (id) do nothing
    returning 1
  ) select count(*) into n_clubs from ins;

  -- Своя цена в валюте товара, как в v3: товар, вариант, тариф.
  with own as (
    select p.id, upper(coalesce(nullif(p.currency, ''), 'KZT')) c, p.price from public.products p
    where p.bot_id = p_bot_id
    union all
    select v.id, upper(coalesce(nullif(pp.currency, ''), 'KZT')), v.price from public.product_variants v
    join public.products pp on pp.bot_id = p_bot_id and pp.id = v.product_id
    where v.bot_id = p_bot_id
    union all
    select t.id, upper(coalesce(nullif(t.currency, ''), 'KZT')), t.price from public.vip_tariffs t
    where t.bot_id = p_bot_id
  ), ins as (
    insert into v4.product_prices (bot_id, product_id, currency, amount_minor)
    select p_bot_id, o.id, o.c, round(coalesce(o.price, 0) * 100)::bigint
    from own o
    where o.c <> cur and o.c ~ '^[A-Z]{3}$'
      and exists (select 1 from v4.products v where v.bot_id = p_bot_id and v.id = o.id)
    on conflict (product_id, currency) do nothing
    returning 1
  ) select count(*) into n_prices from ins;

  return jsonb_build_object(
    'copied', jsonb_build_object('products', n_products, 'variants', n_variants, 'clubs', n_clubs,
                                 'own_prices', n_prices),
    'currency', cur,
    -- Без курса: остались в v3, в отчёте переезда — «проверить».
    'no_rate', jsonb_build_object(
      'products', (select count(*) from public.products p
                   where p.bot_id = p_bot_id and upper(coalesce(nullif(p.currency, ''), 'KZT')) <> cur
                     and not exists (select 1 from v4.products v where v.bot_id = p_bot_id and v.id = p.id)),
      'clubs', (select count(*) from public.vip_tariffs t
                where t.bot_id = p_bot_id and upper(coalesce(nullif(t.currency, ''), 'KZT')) <> cur
                  and not exists (select 1 from v4.products v where v.bot_id = p_bot_id and v.id = t.id))),
    'currencies', coalesce((select jsonb_agg(distinct upper(coalesce(nullif(p.currency, ''), 'KZT')))
                            from public.products p
                            where p.bot_id = p_bot_id and upper(coalesce(nullif(p.currency, ''), 'KZT')) <> cur),
                           '[]'::jsonb));
end $$;

revoke all on function v4.usd_factor(jsonb, text, text), v4.copy_other_currency(uuid, jsonb)
  from public, anon, authenticated, tenant_bot;
grant execute on function v4.usd_factor(jsonb, text, text), v4.copy_other_currency(uuid, jsonb) to service_role;

select v4.bump_schema(160);

-- Проверка:
-- select version from v4.schema_version where id;   -- 160
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'v4' and p.proname in ('copy_other_currency', 'usd_factor');   -- 2
