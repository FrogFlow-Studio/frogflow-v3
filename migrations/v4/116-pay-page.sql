-- v4/116: одна страница оплаты на все шлюзы (разбор 06.12, 12.9; решение Якова 12.12).
-- Только схема v4, public не трогается. На боевую базу ставит отдельное «да».
--
-- Когда в стране покупателя у магазина два и больше онлайн-шлюзов, на шаге оплаты
-- вместо кнопки на каждый шлюз — одна «Оплатить онлайн». Заказ получает способ
-- «online», а «Оплатить» в карточке ведёт на страницу магазина со списком шлюзов
-- (/api/v4/pay/<магазин>/<заказ>). Выбранный там шлюз выдаёт ссылку как раньше;
-- способ заказа остаётся «online», и покупатель может вернуться и выбрать другой.
-- Перевод и звёзды Telegram остаются своими кнопками.

alter table v4.orders drop constraint orders_pay_kind_check;
alter table v4.orders add constraint orders_pay_kind_check
  check (pay_kind in ('transfer', 'prodamus', 'apipay', 'robokassa', 'stripe', 'kaspi', 'nowpayments',
                      'stars', 'online'));

-- Что показать на странице оплаты: страна и язык покупателя и онлайн-шлюзы магазина
-- для страны заказа (или без страны). Перевод и звёзды — не здесь. Заказа нет — null.
create or replace function v4.pay_page(p_bot_id uuid, p_order_id uuid)
returns jsonb
language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object(
    'kind', o.pay_kind,
    'country', o.country,
    'language', b.language,
    'kinds', coalesce((
      select jsonb_agg(k order by k)
      from (select distinct m.kind as k from v4.payment_methods m
            where m.bot_id = o.bot_id and m.active
              and m.kind in ('prodamus', 'apipay', 'robokassa', 'stripe', 'kaspi', 'nowpayments')
              and (m.country = o.country or m.country is null)) x), '[]'::jsonb))
  from v4.orders o
  left join v4.buyers b on b.bot_id = o.bot_id and b.id = o.buyer_id
  where o.bot_id = p_bot_id and o.id = p_order_id
$$;

revoke all on function v4.pay_page(uuid, uuid) from public, anon, authenticated;
grant execute on function v4.pay_page(uuid, uuid) to service_role, tenant_bot;

select v4.bump_schema(116);

-- Проверка (должно вернуть 116, 1 и 1):
-- select v4.schema_version();
-- select count(*) from pg_constraint where connamespace = 'v4'::regnamespace
--   and conname = 'orders_pay_kind_check' and pg_get_constraintdef(oid) like '%online%';
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname = 'pay_page';
