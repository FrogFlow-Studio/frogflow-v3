-- откат v4/045: экран «Заказы» уходит, list_orders (024) остаётся.
drop function if exists v4.orders_page(uuid, text, bigint, timestamptz, uuid, integer);
