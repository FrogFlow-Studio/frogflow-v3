-- Откат v4/082: проверка «заказ этого покупателя» убрана.
drop function if exists v4.order_for_buyer(uuid, uuid, uuid);
