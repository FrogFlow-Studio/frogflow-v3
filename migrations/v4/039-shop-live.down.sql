drop function if exists v4.broadcast_audience(uuid, text, integer);
drop function if exists v4.chat_address(uuid, text, text, timestamptz);
drop function if exists v4.remember_conversation(uuid, text, text, text, text);
drop function if exists v4.cancel_by_buyer(uuid, uuid, text);
drop function if exists v4.buyer_can_cancel(uuid, uuid);
drop function if exists v4.order_status(uuid, uuid);
drop function if exists v4.shop_checkout(uuid);
