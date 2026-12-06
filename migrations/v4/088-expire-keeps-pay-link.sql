-- Истечение заказа не закрывает заказ с живой ссылкой шлюза (разбор 06.12, этап 3).
-- Заказ живёт 7 дней, ссылка на оплату — сутки. Ссылку, выданную на седьмой день,
-- покупатель мог оплатить уже после закрытия: деньги приходили на закрытый заказ
-- (дело «оплата по закрытому заказу»), а товар не выдавался. Теперь такой заказ
-- закрывается на первом шаге после того, как ссылка истекла. Строки не меняются.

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
      -- Живая ссылка шлюза: покупатель может платить прямо сейчас (088).
      and not exists (select 1 from v4.pay_links l where l.order_id = o.id and l.expires_at > p_now)
    order by o.id
  loop
    if v4.close_order(p_bot_id, v_id, 'expired', 'Не оплачен за 7 дней', 'cron') then n := n + 1; end if;
  end loop;
  return n;
end $$;

select v4.bump_schema(88);

-- Проверка (должно вернуть 88):
-- select v4.schema_version();
