drop function if exists v4.web_order_view(uuid, uuid);
drop function if exists v4.certificate_code_of(uuid, uuid, uuid);
drop function if exists v4.certificate_by_code(uuid, text);
-- Уведомление о сертификате — как в 101 (без кода).
create or replace function v4.certificate_to_buyer() returns trigger
language plpgsql security definer set search_path = v4, pg_temp as $$
declare t text;
begin
  select p.title into t from v4.products p where p.bot_id = new.bot_id and p.id = new.product_id;
  perform v4.notify(new.bot_id, 'buyer', 'now', 'certificate',
    'certificate:' || new.buyer_id || ':' || new.product_id, null, null,
    jsonb_build_object('buyer_id', new.buyer_id, 'holder', new.holder,
                       'title', coalesce(t, ''), 'product_id', new.product_id));
  return new;
end $$;
drop index if exists v4.certificates_code;
alter table v4.certificates drop column if exists code;
drop function if exists v4.certificate_code();
drop function if exists v4.claim_cart_handoff(uuid, text, uuid);
drop function if exists v4.create_cart_handoff(uuid, text, jsonb);
drop table if exists v4.cart_handoffs;
drop function if exists v4.buyer_page(uuid, uuid);
drop function if exists v4.store_reviews(uuid, uuid, integer, integer, integer);
drop function if exists v4.store_extras(uuid);
update v4.schema_version set version = 153, updated_at = now() where id and version = 154;
