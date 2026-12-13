-- v4/135: частичная оплата — задаток и оплата при получении (этап 10.4 плана 12.12,
-- перенос v3 payment_mode / deposit_percent, core/fulfillment).
--
-- Магазин выбирает, сколько брать сразу за заказ с физическим товаром:
--  * full — всё сразу (как было);
--  * deposit — задаток deposit_percent % (1–100, по умолчанию 30, как в v3),
--    остаток — когда угодно до выдачи: шаг «Готов» напоминает покупателю об остатке;
--  * on_receipt — сразу ничего, оплата при получении (продавец записывает сам).
-- Цифровые заказы (без физического товара) всегда платятся целиком.
-- Сколько просить сейчас — v4.order_pay_now: ссылка шлюза, страница оплаты и
-- карточка заказа берут эту сумму. Деньги по-прежнему только в книге: задаток —
-- обычная запись payment, заказ становится оплаченным, когда книга покрыла сумму.
-- Дело underpaid после задатка не открывается; заказ «при получении» не истекает.

alter table v4.shops add column if not exists payment_mode text not null default 'full'
  check (payment_mode in ('full', 'deposit', 'on_receipt'));
alter table v4.shops add column if not exists deposit_percent integer not null default 30
  check (deposit_percent between 1 and 100);

-- Сколько должно быть внесено до выдачи по правилу магазина: null — правило не
-- действует (цифровой заказ или «всё сразу»), 0 — при получении, иначе задаток.
create or replace function v4.order_deposit_minor(p_bot_id uuid, p_order_id uuid)
returns bigint language sql stable security invoker set search_path = v4, pg_temp as $$
  select case s.payment_mode
           when 'on_receipt' then 0::bigint
           when 'deposit' then round(o.total_minor * s.deposit_percent / 100.0)::bigint
         end
    from v4.orders o
    join v4.shops s on s.bot_id = o.bot_id
   where o.bot_id = p_bot_id and o.id = p_order_id and s.payment_mode <> 'full'
     and exists (select 1 from v4.order_items i join v4.products p
                   on p.bot_id = i.bot_id and p.id = i.product_id
                  where i.bot_id = o.bot_id and i.order_id = o.id and p.physical)
$$;

-- Задаток покрыт: правило действует и книга внесла не меньше задатка.
create or replace function v4.order_deposit_met(p_bot_id uuid, p_order_id uuid)
returns boolean language sql stable security invoker set search_path = v4, pg_temp as $$
  select coalesce((select v4.order_paid_minor(o.id, o.currency) >= d.minor
                     from v4.orders o
                     cross join lateral (select v4.order_deposit_minor(p_bot_id, p_order_id) as minor) d
                    where o.bot_id = p_bot_id and o.id = p_order_id and d.minor is not null), false)
$$;

-- Сколько просить сейчас: задаток минус внесённое, пока он не покрыт; при
-- получении — 0; иначе весь долг. Никогда не больше долга и не меньше 0.
create or replace function v4.order_pay_now(p_bot_id uuid, p_order_id uuid)
returns bigint language sql stable security invoker set search_path = v4, pg_temp as $$
  select case
           when d.minor is null then m.due_minor
           when d.minor = 0 then 0::bigint
           when m.paid_minor < d.minor then least(d.minor - m.paid_minor, m.due_minor)
           else m.due_minor
         end
    from v4.order_money m
   cross join lateral (select v4.order_deposit_minor(p_bot_id, p_order_id) as minor) d
   where m.bot_id = p_bot_id and m.order_id = p_order_id
$$;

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
      -- 135: задаток внесён (или оплата при получении) — частичная оплата ожидаема, дела нет.
      if m.money_state = 'partial' and not v4.order_deposit_met(o.bot_id, o.id) then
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


-- Заказ «при получении» не истекает за 7 дней: денег до выдачи и не ждём.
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
      and v4.order_deposit_minor(p_bot_id, o.id) is distinct from 0
    order by o.id
  loop
    if v4.close_order(p_bot_id, v_id, 'expired', 'Не оплачен за 7 дней', 'cron') then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- Шаг выдачи с долгом: в уведомлении покупателю — остаток (118 + сумма).
create or replace function v4.advance_fulfillment(
  p_bot_id uuid, p_order_id uuid, p_step text, p_created_by text
) returns text language plpgsql as $$
declare
  last_step text;
  expect text;
  o record;
  due record;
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
    -- 135: «Готов» и «Передан» с долгом — покупатель видит остаток к оплате.
    select m.due_minor, m.currency into due from v4.order_money m
     where m.bot_id = p_bot_id and m.order_id = p_order_id;
    perform v4.notify(p_bot_id, 'buyer', 'now', 'fulfill_step',
      'fulfill_step:' || p_order_id::text || ':' || p_step, null, p_order_id,
      jsonb_build_object('buyer_id', o.buyer_id, 'order_no', o.no, 'step', p_step)
      || case when p_step in ('ready', 'handed') and coalesce(due.due_minor, 0) > 0
              then jsonb_build_object('due_minor', due.due_minor, 'currency', due.currency)
              else '{}'::jsonb end);
  end if;
  return p_step;
end $$;

-- Правило оплаты магазина (панель «Настройки (v4)» и помощник).
create or replace function v4.set_payment_mode(p_bot_id uuid, p_mode text, p_percent integer)
returns void language plpgsql security definer set search_path = v4, pg_temp as $$
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if p_mode not in ('full', 'deposit', 'on_receipt') then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  if p_percent is not null and (p_percent < 1 or p_percent > 100) then
    raise exception using errcode = 'P0001', message = 'v4:amount_not_positive';
  end if;
  update v4.shops set payment_mode = p_mode, deposit_percent = coalesce(p_percent, deposit_percent)
   where bot_id = p_bot_id;
  if not found then raise exception using errcode = 'P0001', message = 'v4:shop_not_found'; end if;
end $$;

revoke all on function
  v4.order_deposit_minor(uuid, uuid),
  v4.order_deposit_met(uuid, uuid),
  v4.order_pay_now(uuid, uuid),
  v4.set_payment_mode(uuid, text, integer)
  from public, anon, authenticated;
grant execute on function
  v4.order_deposit_minor(uuid, uuid),
  v4.order_deposit_met(uuid, uuid),
  v4.order_pay_now(uuid, uuid),
  v4.set_payment_mode(uuid, text, integer)
  to service_role, tenant_bot;

select v4.bump_schema(135);

-- Проверка (должно вернуть 135 и 2):
-- select v4.schema_version();
-- select count(*) from information_schema.columns
--  where table_schema = 'v4' and table_name = 'shops' and column_name in ('payment_mode', 'deposit_percent');
