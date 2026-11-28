-- Откат v4/030. Только схема v4.

drop function if exists v4.receipt_seen(uuid, text);
drop function if exists v4.order_step(uuid, uuid);
