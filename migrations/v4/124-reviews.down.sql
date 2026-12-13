-- Откат 124: оценки товаров. Уведомления остаются; оценки уходят вместе с таблицей.

drop function if exists v4.reviews_page(uuid, integer, integer);
drop function if exists v4.review_ask_days(uuid);
drop function if exists v4.queue_review_asks(uuid, timestamptz);
drop function if exists v4.carry_review(uuid, bigint, uuid, integer, text, timestamptz);
drop function if exists v4.product_rating(uuid, uuid);
drop function if exists v4.save_review(uuid, uuid, uuid, integer);
drop function if exists v4.set_review_ask_days(uuid, integer);
drop table if exists v4.reviews;
alter table v4.shops drop column if exists review_ask_days;

update v4.schema_version set version = 123, updated_at = now() where id and version = 124;
