-- Откат v4/033. Только схема v4.

drop trigger if exists order_items_same_shelf on v4.order_items;
drop function if exists v4.order_item_same_shelf();

create or replace function v4.move_stock(
  p_bot_id uuid, p_product_id uuid, p_delta integer, p_reason text,
  p_external_ref text, p_created_by text
) returns integer language plpgsql as $$
declare
  on_hand integer;
  wrote integer;
begin
  perform 1 from v4.products where id = p_product_id and bot_id = p_bot_id for update;
  if not found then raise exception using errcode = 'P0001', message = 'v4:product_not_found'; end if;
  if p_reason not in ('receipt', 'sale', 'writeoff', 'stocktake', 'return')
     or p_delta is null or p_delta = 0 then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  on_hand := v4.stock_on_hand(p_bot_id, p_product_id);
  if on_hand + p_delta < 0 then
    raise exception using errcode = 'P0001', message = 'v4:stock_negative';
  end if;
  insert into v4.stock_moves (bot_id, product_id, delta, reason, external_ref, created_by)
  values (p_bot_id, p_product_id, p_delta, p_reason, p_external_ref, p_created_by)
  on conflict (bot_id, external_ref) do nothing;
  get diagnostics wrote = row_count;
  if wrote = 1 and on_hand + p_delta = 0 then
    perform v4.open_case(p_bot_id, 'stock_low', 'product:' || p_product_id::text, p_created_by, null, null,
      jsonb_build_object('product_id', p_product_id));
  end if;
  return v4.stock_on_hand(p_bot_id, p_product_id);
end $$;

create or replace function v4.set_fulfillment(
  p_bot_id uuid, p_order_id uuid, p_on date, p_zone text, p_address text, p_flower jsonb default null
) returns boolean language plpgsql as $$
begin
  update v4.orders set
    fulfill_on = p_on,
    fulfill_zone = p_zone,
    fulfill_address = p_address,
    flower = p_flower
  where id = p_order_id and bot_id = p_bot_id;
  return found;
end $$;

drop function if exists v4.student_card(uuid, uuid);
drop function if exists v4.extend_access(uuid, uuid, timestamptz, text);
drop function if exists v4.issue_certificate(uuid, uuid, uuid, text);
drop function if exists v4.reset_quiz(uuid, uuid, uuid, text);
drop function if exists v4.pause_quiz(uuid, uuid, uuid, text);
drop function if exists v4.submit_quiz(uuid, uuid, uuid, boolean, text);
drop function if exists v4.submit_homework(uuid, uuid, uuid, text, text);
drop function if exists v4.next_lesson(uuid);
drop function if exists v4.stale_stock(uuid, timestamptz);
drop function if exists v4.ping_waitlist(uuid);
drop function if exists v4.notify_waitlist(uuid, uuid);

drop table if exists v4.access_events;
drop table if exists v4.certificates;
drop table if exists v4.quiz_attempts;
drop table if exists v4.homework;

alter table v4.products drop column if exists low_at;
alter table v4.products drop column if exists cost_minor;
alter table v4.products drop column if exists lead_days;
