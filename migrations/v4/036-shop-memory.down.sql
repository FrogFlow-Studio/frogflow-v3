drop function if exists v4.save_shop_memory(uuid, text, text, jsonb, integer);
drop function if exists v4.load_shop_memory(uuid, text, text);

alter table v4.buyer_channels drop constraint if exists buyer_channels_shop_memory_size;
alter table v4.buyer_channels drop column if exists shop_memory;
alter table v4.buyer_channels drop column if exists shop_rev;
