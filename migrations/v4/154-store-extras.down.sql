drop function if exists v4.claim_cart_handoff(uuid, text, uuid);
drop function if exists v4.create_cart_handoff(uuid, text, jsonb);
drop table if exists v4.cart_handoffs;
drop function if exists v4.buyer_page(uuid, uuid);
drop function if exists v4.store_reviews(uuid, uuid, integer, integer, integer);
drop function if exists v4.store_extras(uuid);
update v4.schema_version set version = 153, updated_at = now() where id and version = 154;
