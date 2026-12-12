-- Откат v4/116: страницы оплаты больше нет. Откат откажет, если у заказов уже есть
-- способ «online» — такие заказы решает оператор вручную, молча не меняем.

drop function if exists v4.pay_page(uuid, uuid);

alter table v4.orders drop constraint orders_pay_kind_check;
alter table v4.orders add constraint orders_pay_kind_check
  check (pay_kind in ('transfer', 'prodamus', 'apipay', 'robokassa', 'stripe', 'kaspi', 'nowpayments',
                      'stars'));

update v4.schema_version set version = 115, updated_at = now() where id and version = 116;
