-- v4/146: правило оплаты фиксируется на заказе (этап 5, проход 2 «деньги»).
--
-- В 135 задаток и «оплата при получении» считались по текущей настройке магазина.
-- Продавец переключил «при получении» на «всё сразу» — открытые заказы, которым
-- покупатель уже прочитал «оплата при получении», через 7 дней истекали (expire_orders),
-- а заказ с внесённым задатком после переключения открывал дело «недоплата».
-- Теперь правило и процент ставятся на заказ при создании (триггер), и все расчёты
-- (order_deposit_minor → order_pay_now, order_deposit_met, expire_orders) берут их.
-- Старые заказы получают текущее правило магазина — другого источника нет.
-- Денежные таблицы не меняются. Схема только v4.

alter table v4.orders add column if not exists pay_rule text
  check (pay_rule is null or pay_rule in ('full', 'deposit', 'on_receipt'));
alter table v4.orders add column if not exists deposit_percent integer
  check (deposit_percent is null or deposit_percent between 1 and 100);

create or replace function v4.orders_pay_rule() returns trigger language plpgsql as $$
begin
  if new.pay_rule is null then
    select s.payment_mode, s.deposit_percent into new.pay_rule, new.deposit_percent
      from v4.shops s where s.bot_id = new.bot_id;
  end if;
  return new;
end $$;
drop trigger if exists orders_pay_rule on v4.orders;
create trigger orders_pay_rule before insert on v4.orders
  for each row execute function v4.orders_pay_rule();

update v4.orders o set pay_rule = s.payment_mode, deposit_percent = s.deposit_percent
  from v4.shops s where s.bot_id = o.bot_id and o.pay_rule is null;

create or replace function v4.order_deposit_minor(p_bot_id uuid, p_order_id uuid)
returns bigint language sql stable security invoker set search_path = v4, pg_temp as $$
  select case coalesce(o.pay_rule, s.payment_mode)
           when 'on_receipt' then 0::bigint
           when 'deposit' then
             round(o.total_minor * coalesce(o.deposit_percent, s.deposit_percent) / 100.0)::bigint
         end
    from v4.orders o
    join v4.shops s on s.bot_id = o.bot_id
   where o.bot_id = p_bot_id and o.id = p_order_id
     and coalesce(o.pay_rule, s.payment_mode) <> 'full'
     and exists (select 1 from v4.order_items i join v4.products p
                   on p.bot_id = i.bot_id and p.id = i.product_id
                  where i.bot_id = o.bot_id and i.order_id = o.id and p.physical)
$$;

select v4.bump_schema(146);

-- Проверка (должно вернуть 146 и 0):
-- select v4.schema_version();
-- select count(*) from v4.orders where pay_rule is null;
