-- Откат v4/115: одна корзина. Mini App вернётся к корзине в браузере; строки корзин пропадут.

drop function if exists v4.cart_clear(uuid, uuid, text, integer);
drop function if exists v4.cart_offered(uuid, uuid, integer, text);
drop function if exists v4.cart_save(uuid, uuid, jsonb, integer);
drop function if exists v4.cart_of(uuid, uuid);
drop table if exists v4.carts;

update v4.schema_version set version = 114, updated_at = now() where id and version = 115;
