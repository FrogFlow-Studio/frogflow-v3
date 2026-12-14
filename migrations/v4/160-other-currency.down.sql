-- Откат 160: перенос товаров не в основной валюте.
drop function if exists v4.copy_other_currency(uuid, jsonb);
drop function if exists v4.usd_factor(jsonb, text, text);
update v4.schema_version set version = 159, updated_at = now() where id and version = 160;
