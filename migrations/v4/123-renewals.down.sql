-- Откат 123: товары-подписки. Уведомления остаются; отказы покупателей (renew_off) уходят вместе с таблицей.

drop function if exists v4.product_renew_days(uuid, uuid);
drop function if exists v4.queue_renewals(uuid, timestamptz);
drop function if exists v4.renew_stop(uuid, uuid, uuid);
drop function if exists v4.set_renew_days(uuid, uuid, integer);
drop table if exists v4.renew_off;
alter table v4.products drop column if exists renew_days;

update v4.schema_version set version = 122, updated_at = now() where id and version = 123;
