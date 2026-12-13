-- Откат 136: счёт и акт. Реквизиты покупателей удаляются вместе с таблицей.
drop function if exists v4.order_document(uuid, uuid);
drop function if exists v4.save_order_buyer_legal(uuid, uuid, text, text, text, integer, text);
drop table if exists v4.order_buyer_legal;
