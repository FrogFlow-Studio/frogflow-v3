-- Откат 094: функций своей цены в валюте нет, amount_minor снова not null.
-- Строки с null значили «по курсу» — то же, что их отсутствие, поэтому откат
-- (под владельцем схемы, не ролью приложения) убирает их перед not null.
drop function if exists v4.list_currency_prices(uuid, uuid);
drop function if exists v4.set_currency_price(uuid, uuid, text, bigint);
delete from v4.product_prices where amount_minor is null;
alter table v4.product_prices alter column amount_minor set not null;

update v4.schema_version set version = 93, updated_at = now() where id and version = 94;
