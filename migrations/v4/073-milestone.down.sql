drop function if exists v4.buyer_block(uuid, uuid);
drop function if exists v4.unblock_buyer(uuid, uuid, text);
drop function if exists v4.block_buyer(uuid, uuid, text, text);
drop function if exists v4.draw_raffle(uuid, uuid);
drop function if exists v4.move_deal(uuid, uuid, text);
drop function if exists v4.list_deals(uuid);
drop function if exists v4.open_deal(uuid, uuid, uuid);
drop function if exists v4.earn_order_points(uuid, uuid, integer, text);
drop function if exists v4.cancel_bundle(uuid, uuid, text);
drop function if exists v4.buy_bundle(uuid, uuid, uuid, text);
drop function if exists v4.save_bundle(uuid, text, bigint, bigint, text, jsonb);
drop function if exists v4.profit_by_currency(uuid);

drop table if exists v4.team_log;
drop table if exists v4.buyer_blocks;
drop table if exists v4.raffle_wins;
drop table if exists v4.raffles;
drop table if exists v4.deals;
drop table if exists v4.bundle_items;
drop table if exists v4.bundles;

alter table v4.orders drop column if exists bundle_id;
