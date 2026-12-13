-- Откат 146: правило оплаты снова по текущей настройке магазина (как в 135).
create or replace function v4.order_deposit_minor(p_bot_id uuid, p_order_id uuid)
returns bigint language sql stable security invoker set search_path = v4, pg_temp as $$
  select case s.payment_mode
           when 'on_receipt' then 0::bigint
           when 'deposit' then round(o.total_minor * s.deposit_percent / 100.0)::bigint
         end
    from v4.orders o
    join v4.shops s on s.bot_id = o.bot_id
   where o.bot_id = p_bot_id and o.id = p_order_id and s.payment_mode <> 'full'
     and exists (select 1 from v4.order_items i join v4.products p
                   on p.bot_id = i.bot_id and p.id = i.product_id
                  where i.bot_id = o.bot_id and i.order_id = o.id and p.physical)
$$;
drop trigger if exists orders_pay_rule on v4.orders;
drop function if exists v4.orders_pay_rule();
alter table v4.orders drop column if exists deposit_percent;
alter table v4.orders drop column if exists pay_rule;
update v4.schema_version set version = 145, updated_at = now() where id and version = 146;
