-- Откат 099: ответ продавца снова без номера заказа (тело 041).
create or replace function v4.buyer_from_seller_reply() returns trigger
language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  c v4.cases;
begin
  select * into c from v4.cases where bot_id = new.bot_id and id = new.case_id;
  if c.buyer_id is null then return new; end if;
  perform v4.notify(new.bot_id, 'buyer', 'now', 'seller_reply', 'seller_reply:' || new.id,
    c.id, c.order_id, jsonb_build_object('buyer_id', c.buyer_id, 'text', new.text));
  return new;
end $$;

update v4.schema_version set version = 98, updated_at = now() where id and version = 99;
