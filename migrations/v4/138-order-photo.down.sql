-- Откат 138: фото упаковки. Уже поставленные уведомления остаются в очереди.
drop function if exists v4.send_order_photo(uuid, uuid, text);
