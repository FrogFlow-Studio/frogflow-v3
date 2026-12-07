-- v4/099: ответ продавца покупателю — с номером заказа (разбор 16.3). Раньше
-- «Продавец: …» приходил отдельным сообщением без номера: покупатель с двумя
-- заказами не понимал, о каком речь. Номер берётся из заказа дела, если он есть.
-- Схема только v4.

create or replace function v4.buyer_from_seller_reply() returns trigger
language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  c v4.cases;
  n bigint;
begin
  select * into c from v4.cases where bot_id = new.bot_id and id = new.case_id;
  if c.buyer_id is null then return new; end if;
  if c.order_id is not null then
    select o.no into n from v4.orders o where o.bot_id = new.bot_id and o.id = c.order_id;
  end if;
  perform v4.notify(new.bot_id, 'buyer', 'now', 'seller_reply', 'seller_reply:' || new.id,
    c.id, c.order_id,
    jsonb_build_object('buyer_id', c.buyer_id, 'text', new.text)
      || case when n is null then '{}'::jsonb else jsonb_build_object('order_no', n) end);
  return new;
end $$;

select v4.bump_schema(99);

-- Проверка (должно вернуть 99 и true):
-- select v4.schema_version();
-- select prosrc like '%order_no%' from pg_proc where proname = 'buyer_from_seller_reply';
