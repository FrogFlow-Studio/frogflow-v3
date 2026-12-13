-- Откат 135: задаток. Функции правила снимаются, дела и истечение — как до 135.
create or replace function v4.cases_from_order_event() returns trigger language plpgsql as $$
declare
  o v4.orders;
  m record;
begin
  select * into o from v4.orders where id = new.order_id;
  if o.is_test then return new; end if;
  case new.kind
    when 'receipt_submitted' then
      perform v4.open_case(new.bot_id, 'receipt_review', 'receipt:' || (new.detail ->> 'receipt_id'), new.created_by,
                           o.buyer_id, o.id, jsonb_build_object('order_no', o.no, 'receipt_id', new.detail ->> 'receipt_id',
                           'suspicious', new.detail -> 'suspicious'));
    when 'receipt_accepted', 'receipt_rejected' then
      perform v4.close_cases_for(new.bot_id, 'receipt_review', 'receipt:' || (new.detail ->> 'receipt_id'),
                                 case new.kind when 'receipt_accepted' then 'Чек принят' else 'Чек отклонён' end, new.created_by);
    when 'payment' then
      select * into m from v4.order_money where order_id = o.id;
      if m.money_state = 'partial' then
        perform v4.open_case(new.bot_id, 'underpaid', 'order:' || o.id, new.created_by, o.buyer_id, o.id,
                             jsonb_build_object('order_no', o.no, 'due_minor', m.due_minor, 'currency', o.currency));
      end if;
    when 'paid' then
      perform v4.close_cases_for(new.bot_id, 'underpaid', 'order:' || o.id, 'Заказ оплачен полностью', new.created_by);
      perform v4.close_cases_for(new.bot_id, 'cant_pay', 'buyer:' || o.buyer_id, 'Покупатель оплатил', new.created_by);
    when 'payment_on_closed' then
      perform v4.open_case(new.bot_id, 'payment_on_closed', 'order:' || o.id, new.created_by, o.buyer_id, o.id,
                           jsonb_build_object('order_no', o.no, 'status', new.detail ->> 'status'));
    when 'currency_mismatch' then
      perform v4.open_case(new.bot_id, 'currency_mismatch', 'order:' || o.id, new.created_by, o.buyer_id, o.id,
                           jsonb_build_object('order_no', o.no, 'order_currency', o.currency));
    when 'chargeback' then
      perform v4.open_case(new.bot_id, 'chargeback', 'order:' || o.id, new.created_by, o.buyer_id, o.id,
                           jsonb_build_object('order_no', o.no, 'amount_minor', new.detail -> 'amount_minor',
                           'currency', new.detail ->> 'currency'));
    else null;
  end case;
  return new;
end $$;


create or replace function v4.expire_orders(p_bot_id uuid, p_now timestamptz default now())
returns integer language plpgsql as $$
declare
  v_id uuid;
  n integer := 0;
begin
  for v_id in
    select o.id from v4.orders o
    where o.bot_id = p_bot_id and o.status = 'open' and o.expires_at <= p_now
      and not exists (select 1 from v4.ledger l where l.order_id = o.id)
      and not exists (select 1 from v4.receipts r where r.order_id = o.id and r.status = 'waiting')
      -- Живая ссылка шлюза: покупатель может платить прямо сейчас (088).
      and not exists (select 1 from v4.pay_links l where l.order_id = o.id and l.expires_at > p_now)
    order by o.id
  loop
    if v4.close_order(p_bot_id, v_id, 'expired', 'Не оплачен за 7 дней', 'cron') then n := n + 1; end if;
  end loop;
  return n;
end $$;

create or replace function v4.advance_fulfillment(
  p_bot_id uuid, p_order_id uuid, p_step text, p_created_by text
) returns text language plpgsql as $$
declare
  last_step text;
  expect text;
  o record;
begin
  select id, no, buyer_id into o from v4.orders
   where id = p_order_id and bot_id = p_bot_id for update;
  if not found then raise exception using errcode = 'P0001', message = 'v4:order_not_found'; end if;
  select step into last_step from v4.fulfillment_steps
   where order_id = p_order_id order by id desc limit 1;
  expect := case last_step
    when 'accepted' then 'working'
    when 'working' then 'ready'
    when 'ready' then 'handed'
    else 'accepted' end;
  if last_step = 'handed' or p_step is distinct from expect then
    raise exception using errcode = 'P0001', message = 'v4:bad_step';
  end if;
  insert into v4.fulfillment_steps (bot_id, order_id, step, created_by)
  values (p_bot_id, p_order_id, p_step, p_created_by);
  if p_step = 'accepted' then
    perform v4.open_case(p_bot_id, 'fulfillment', 'order:' || p_order_id::text, p_created_by,
      null, p_order_id, jsonb_build_object('step', p_step));
  end if;
  if o.buyer_id is not null then
    perform v4.notify(p_bot_id, 'buyer', 'now', 'fulfill_step',
      'fulfill_step:' || p_order_id::text || ':' || p_step, null, p_order_id,
      jsonb_build_object('buyer_id', o.buyer_id, 'order_no', o.no, 'step', p_step));
  end if;
  return p_step;
end $$;

drop function if exists v4.set_payment_mode(uuid, text, integer);
drop function if exists v4.order_pay_now(uuid, uuid);
drop function if exists v4.order_deposit_met(uuid, uuid);
drop function if exists v4.order_deposit_minor(uuid, uuid);
alter table v4.shops drop column if exists deposit_percent;
alter table v4.shops drop column if exists payment_mode;
