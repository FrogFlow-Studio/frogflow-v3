-- Откат v4/088: истечение заказа снова не смотрит на ссылки шлюза (как в 002), версия 87.
create or replace function v4.expire_orders(p_bot_id uuid, p_now timestamptz default now())
returns integer language plpgsql as $$
declare
  v_id uuid;
  n integer := 0;
begin
  for v_id in
    select o.id from v4.orders o
    where o.bot_id = p_bot_id and o.status = 'open' and o.expires_at <= p_now
      and not exists (select 1 from v4.ledger l where l.order_id = o.id)
      and not exists (select 1 from v4.receipts r where r.order_id = o.id and r.status = 'waiting')
    order by o.id
  loop
    if v4.close_order(p_bot_id, v_id, 'expired', 'Не оплачен за 7 дней', 'cron') then n := n + 1; end if;
  end loop;
  return n;
end $$;

update v4.schema_version set version = 87, updated_at = now() where id and version = 88;
