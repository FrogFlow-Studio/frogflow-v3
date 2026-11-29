drop trigger if exists seller_replies_buyer on v4.seller_replies;
drop function if exists v4.buyer_from_seller_reply();
drop trigger if exists order_events_buyer_receipt on v4.order_events;
drop function if exists v4.buyer_from_receipt();
drop function if exists v4.order_pay(uuid, uuid);
drop function if exists v4.set_pay_kind(uuid, uuid, text);
alter table v4.orders drop column if exists pay_kind;
drop function if exists v4.remember_buyer(uuid, uuid, text, text);
revoke update (language, country) on v4.buyers from tenant_bot;
-- buyer_can_cancel как в 039 (без ссылок шлюза).
create or replace function v4.buyer_can_cancel(p_bot_id uuid, p_order_id uuid)
returns boolean
language sql stable security invoker set search_path = v4, pg_temp as $$
  select exists (
    select 1 from v4.orders o
    where o.bot_id = p_bot_id and o.id = p_order_id and o.status = 'open'
      and not exists (select 1 from v4.ledger l where l.order_id = o.id)
      and not exists (select 1 from v4.receipts r where r.order_id = o.id and r.status = 'waiting'))
$$;
