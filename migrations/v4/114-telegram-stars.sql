-- v4/114: оплата звёздами Telegram (Stars) в магазине v4 (разбор 06.12: дыра 11, 4.4;
-- решение Якова 12.12 — перенести оплату Stars из v3).
-- Только схема v4, public не трогается.
--
-- Stars — не строка способа оплаты продавца, а модуль магазина telegram_stars и курс
-- «1 ⭐ = X» в его настройках (как в v3, core/payments/stars). Кнопку «Звёзды Telegram»
-- бот показывает только в Telegram, когда модуль включён и курс записан. Заказу нужен
-- способ «stars» (pay_kind), книге — метод платежа «stars». Сумма в книге — долг
-- заказа в его валюте, сколько звёзд и номер платежа Telegram — в примечании и
-- external_ref (повтор того же платежа — та же запись).

alter table v4.ledger drop constraint ledger_method_check;
alter table v4.ledger add constraint ledger_method_check
  check (method in ('transfer', 'prodamus', 'apipay', 'robokassa', 'stripe', 'kaspi', 'nowpayments',
                    'stars', 'manual', 'legacy'));

alter table v4.orders drop constraint orders_pay_kind_check;
alter table v4.orders add constraint orders_pay_kind_check
  check (pay_kind in ('transfer', 'prodamus', 'apipay', 'robokassa', 'stripe', 'kaspi', 'nowpayments',
                      'stars'));

select v4.bump_schema(114);

-- Проверка (должно вернуть 114 и 2):
-- select v4.schema_version();
-- select count(*) from pg_constraint where connamespace = 'v4'::regnamespace
--   and conname in ('ledger_method_check', 'orders_pay_kind_check')
--   and pg_get_constraintdef(oid) like '%stars%';
