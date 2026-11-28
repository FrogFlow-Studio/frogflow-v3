update v4.case_policies set owner = 'operator' where kind = 'seller_request';

drop function if exists v4.buyer_card(uuid, uuid);
drop function if exists v4.order_sheet(uuid, uuid);
