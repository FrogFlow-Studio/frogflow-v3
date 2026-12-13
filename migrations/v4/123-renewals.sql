-- v4/123: товары-подписки, как в v3 (этап 9.3 плана 12.12, модуль subscriptions).
--
-- В v3 у товара бывает срок N дней (app_settings product_subscription:<id>); через
-- N дней после оплаченного заказа бот напоминает продлить (кнопки «Продлить» и
-- «Не напоминать»), если покупатель не заказал товар снова и не отказался.
-- Автосписания нет и здесь. В v4 этого не было совсем. Теперь:
--  * v4.products.renew_days — срок 7–365 дней, null — не подписка;
--  * v4.renew_off — покупатель сказал «не напоминать» про этот товар;
--  * queue_renewals — днём по поясу магазина (10–20 ч) ставит покупателю одно
--    уведомление renew_remind на заказ и товар (dedupe renew:<заказ>:<товар>):
--    только последний оплаченный заказ покупателя с этим товаром, возраст от N до
--    N+5 дней (догоняем пропущенные прогоны), без более нового живого заказа с
--    товаром, без отказа и без блокировки покупателя;
--  * set_renew_days и renew_stop — из панели/помощника/переноса и кнопки покупателя.
-- Денежные таблицы не меняются. Схема только v4.

alter table v4.products add column if not exists renew_days integer
  check (renew_days is null or renew_days between 7 and 365);

create table if not exists v4.renew_off (
  bot_id uuid not null,
  buyer_id uuid not null,
  product_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (bot_id, buyer_id, product_id)
);
alter table v4.renew_off enable row level security;
drop policy if exists tenant_isolation on v4.renew_off;
create policy tenant_isolation on v4.renew_off for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.renew_off from public, anon, authenticated, tenant_bot;
grant select, insert on v4.renew_off to service_role, tenant_bot;

create or replace function v4.set_renew_days(p_bot_id uuid, p_product_id uuid, p_days integer)
returns integer language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  d integer;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if p_days is not null and (p_days < 7 or p_days > 365) then
    raise exception using errcode = 'P0001', message = 'v4:renew_days';
  end if;
  update v4.products set renew_days = p_days where id = p_product_id and bot_id = p_bot_id
    returning renew_days into d;
  if not found then raise exception using errcode = 'P0001', message = 'v4:product_not_found'; end if;
  return d;
end $$;

-- Кнопка «Не напоминать»: один раз на покупателя и товар; true — записали сейчас.
create or replace function v4.renew_stop(p_bot_id uuid, p_buyer_id uuid, p_product_id uuid)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if not exists (select 1 from v4.products where id = p_product_id and bot_id = p_bot_id) then
    return false;
  end if;
  insert into v4.renew_off (bot_id, buyer_id, product_id) values (p_bot_id, p_buyer_id, p_product_id)
  on conflict do nothing;
  return found;
end $$;

create or replace function v4.queue_renewals(p_bot_id uuid, p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  tz text;
  h integer;
  r record;
  n integer := 0;
begin
  select timezone into tz from v4.shops where bot_id = p_bot_id;
  if tz is null then return 0; end if;
  h := extract(hour from (p_now at time zone tz))::integer;
  if h < 10 or h >= 20 then return 0; end if;
  for r in
    with last_paid as (
      select distinct on (o.buyer_id, p.id)
        o.id as order_id, o.no, o.buyer_id, o.created_at, p.id as product_id, p.title, p.renew_days
      from v4.orders o
      join v4.order_items oi on oi.order_id = o.id and oi.bot_id = o.bot_id
      join v4.products p on p.id = oi.product_id and p.bot_id = o.bot_id
      where o.bot_id = p_bot_id and not o.is_test and p.renew_days is not null and p.status = 'active'
        and o.status in ('open', 'fulfilled')
        and v4.order_paid_minor(o.id, o.currency) >= o.total_minor
        and o.created_at >= p_now - make_interval(days => p.renew_days + 5)
      order by o.buyer_id, p.id, o.created_at desc, o.id desc
    )
    select lp.* from last_paid lp
    where lp.created_at <= p_now - make_interval(days => lp.renew_days)
      and not exists (
        select 1 from v4.orders o2 join v4.order_items i2 on i2.order_id = o2.id and i2.bot_id = o2.bot_id
        where o2.bot_id = p_bot_id and o2.buyer_id = lp.buyer_id and i2.product_id = lp.product_id
          and o2.created_at > lp.created_at and o2.status not in ('cancelled', 'expired'))
      and not exists (select 1 from v4.renew_off f
                      where f.bot_id = p_bot_id and f.buyer_id = lp.buyer_id and f.product_id = lp.product_id)
      and v4.buyer_block(p_bot_id, lp.buyer_id) is null
    order by lp.created_at, lp.order_id
    limit 200
  loop
    if v4.notify(p_bot_id, 'buyer', 'now', 'renew_remind',
         'renew:' || r.order_id::text || ':' || r.product_id::text, null, r.order_id,
         jsonb_build_object('buyer_id', r.buyer_id, 'product_id', r.product_id,
                            'title', r.title, 'days', r.renew_days)) then
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

create or replace function v4.product_renew_days(p_bot_id uuid, p_product_id uuid)
returns integer language sql stable security invoker set search_path = v4, pg_temp as $$
  select renew_days from v4.products where id = p_product_id and bot_id = p_bot_id
$$;

revoke all on function v4.product_renew_days(uuid, uuid) from public, anon, authenticated;
grant execute on function v4.product_renew_days(uuid, uuid) to service_role, tenant_bot;
revoke all on function v4.set_renew_days(uuid, uuid, integer) from public, anon, authenticated;
revoke all on function v4.renew_stop(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function v4.queue_renewals(uuid, timestamptz) from public, anon, authenticated;
grant execute on function v4.set_renew_days(uuid, uuid, integer) to service_role, tenant_bot;
grant execute on function v4.renew_stop(uuid, uuid, uuid) to service_role, tenant_bot;
grant execute on function v4.queue_renewals(uuid, timestamptz) to service_role;

select v4.bump_schema(123);

-- Проверка (должно вернуть 123 и 1):
-- select v4.schema_version();
-- select count(*) from information_schema.columns
--   where table_schema = 'v4' and table_name = 'products' and column_name = 'renew_days';
