-- Откат v4/114: оплаты звёздами больше нет. Откат откажет, если в книге или в заказах
-- уже есть «stars» — такие строки решает оператор вручную, молча не удаляем.

alter table v4.ledger drop constraint ledger_method_check;
alter table v4.ledger add constraint ledger_method_check
  check (method in ('transfer', 'prodamus', 'apipay', 'robokassa', 'stripe', 'kaspi', 'nowpayments',
                    'manual', 'legacy'));

alter table v4.orders drop constraint orders_pay_kind_check;
alter table v4.orders add constraint orders_pay_kind_check
  check (pay_kind in ('transfer', 'prodamus', 'apipay', 'robokassa', 'stripe', 'kaspi', 'nowpayments'));

update v4.schema_version set version = 113, updated_at = now() where id and version = 114;
