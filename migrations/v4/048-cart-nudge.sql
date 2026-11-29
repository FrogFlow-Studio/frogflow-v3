-- v4/048: напоминание о брошенной корзине (опись 03.12: в v4 нет; модуль
-- cart_reminder, AATeach и Копилка). Брошенная корзина в v4 — предложение
-- (v4.offers: товар или «1, 3» с итогом), по которому покупатель не нажал
-- «Купить». Через порог часов (настройка cart_reminder_hours, по умолчанию 6)
-- покупателю одно напоминание: что выбрал и на какую сумму.
--
-- «Один раз» — условная запись до отправки: nudged_at ставит update ... where
-- nudged_at is null, и только выигравший кладёт уведомление (ключ
-- cart_nudge:<предложение>) — в той же транзакции. Два крона сразу не напомнят
-- дважды. Напоминаем только по последнему предложению покупателя, не чаще раза
-- в 7 дней, если после него не было заказа. Instagram и WhatsApp — только пока
-- открыто окно ответа 24 часа (как v3, core/reminders/cart): вне окна не
-- отмечаем, напомним, когда покупатель напишет снова. Не больше 50 за проход.
-- Схема только v4.

create index if not exists offers_nudge on v4.offers (bot_id, created_at)
  where order_id is null and nudged_at is null;

create or replace function v4.nudge_offers(
  p_bot_id uuid, p_after_hours integer, p_now timestamptz default now()
) returns integer language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  f record;
  addr jsonb;
  n integer := 0;
begin
  if coalesce(p_after_hours, 0) < 1 then return 0; end if;
  for f in
    select x.id, x.buyer_id, x.product_ids, x.prices_minor, x.total_minor, x.currency
    from (
      select distinct on (o.buyer_id) o.*
      from v4.offers o
      where o.bot_id = p_bot_id and o.mode = 'live'
      order by o.buyer_id, o.created_at desc, o.id desc
    ) x
    where x.order_id is null and x.nudged_at is null
      and x.expires_at > p_now
      and x.created_at <= p_now - make_interval(hours => least(p_after_hours, 71))
      and not exists (select 1 from v4.orders r
                      where r.bot_id = p_bot_id and r.buyer_id = x.buyer_id
                        and r.created_at >= x.created_at)
      and not exists (select 1 from v4.offers y
                      where y.bot_id = p_bot_id and y.buyer_id = x.buyer_id
                        and y.nudged_at > p_now - interval '7 days')
    order by x.created_at, x.id
    limit 50
  loop
    addr := v4.buyer_address(p_bot_id, f.buyer_id);
    continue when addr is null
      or not v4.reply_window_open(p_bot_id, addr ->> 'channel', addr ->> 'external_id', p_now);
    update v4.offers set nudged_at = p_now where id = f.id and nudged_at is null;
    continue when not found;
    if v4.notify(p_bot_id, 'buyer', 'now', 'cart_nudge', 'cart_nudge:' || f.id, null, null,
         jsonb_build_object(
           'buyer_id', f.buyer_id,
           'offer_id', f.id,
           'titles', (select jsonb_agg(p.title order by u.i)
                        from unnest(f.product_ids) with ordinality u(id, i)
                        join v4.products p on p.bot_id = p_bot_id and p.id = u.id),
           'total_minor', f.total_minor,
           'currency', f.currency)) then
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

revoke all on function v4.nudge_offers(uuid, integer, timestamptz) from public, anon, authenticated, tenant_bot;
grant execute on function v4.nudge_offers(uuid, integer, timestamptz) to service_role;

-- Проверка (должна вернуть 1):
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname = 'nudge_offers';
