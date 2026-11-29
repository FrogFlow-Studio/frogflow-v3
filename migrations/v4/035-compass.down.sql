-- Откат v4/035. Только схема v4.

revoke delete on v4.quiz_attempts from tenant_bot;
drop function if exists v4.money_by_currency(uuid);
drop function if exists v4.product_photos(uuid);
drop function if exists v4.submit_receipt_file(uuid, uuid, text, text, text, text, text);
drop function if exists v4.lesson_reached(uuid, uuid);
drop function if exists v4.buyer_language(uuid, text, text);
drop trigger if exists products_mark_physical on v4.products;
drop function if exists v4.product_mark_physical();
alter table v4.receipts drop column if exists body;
alter table v4.products drop column if exists physical;
