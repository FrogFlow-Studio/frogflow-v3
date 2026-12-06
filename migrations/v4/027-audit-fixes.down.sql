-- Откат v4/027. Только схема v4. Возвращает tick, бронь и отмену к виду до 027.

drop function if exists v4.tick(timestamptz);
create function v4.tick(p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare
  expired integer := 0;
  s record;
begin
  for s in select bot_id from v4.shops order by bot_id loop
    expired := expired + v4.expire_orders(s.bot_id, p_now);
  end loop;
  return jsonb_build_object(
    'cases', v4.tick_cases(p_now),
    'orders_expired', expired,
    'access', v4.expire_access(p_now),
    'notifications_unknown', v4.expire_notification_leases(p_now));
end $$;

drop function if exists v4.sweep_unanswered(timestamptz);
drop function if exists v4.issue_pay_link(uuid, uuid, timestamptz);
drop table if exists v4.pay_links;
drop function if exists v4.append_lesson(uuid, uuid, text);
drop function if exists v4.release_inbound(uuid, text, text);
drop function if exists v4.order_currency(uuid, uuid);
drop function if exists v4.release_turn(uuid, uuid, uuid, bigint, text);

create function v4.release_turn(
  p_bot_id uuid, p_buyer_id uuid, p_turn_id uuid, p_after_message_id bigint
) returns bigint language plpgsql as $$
declare
  pending bigint;
begin
  perform 1 from v4.buyers where bot_id = p_bot_id and id = p_buyer_id for update;
  select count(*) into pending from v4.messages m
  where m.bot_id = p_bot_id and m.buyer_id = p_buyer_id and m.direction = 'in' and m.id > p_after_message_id;
  if pending = 0 then
    update v4.buyers set turn_id = null, turn_until = null
    where bot_id = p_bot_id and id = p_buyer_id and turn_id = p_turn_id;
  end if;
  return pending;
end $$;

revoke all on function v4.release_turn(uuid, uuid, uuid, bigint) from public, anon, authenticated;
grant execute on function v4.release_turn(uuid, uuid, uuid, bigint) to service_role, tenant_bot;

grant execute on function
  v4.ai_settle(uuid, bigint, bigint, integer, timestamptz),
  v4.ai_release(uuid, bigint, timestamptz)
  to tenant_bot;

-- Функции, которые 027 переписал, — к виду до 027 (разбор 06.12, 3.10: откат возвращал их тело из 027).
-- из 018-ai-wallet.sql
create or replace function v4.ai_hold(
  p_bot_id uuid, p_amount_micro_usd bigint, p_purpose text, p_buyer_id uuid default null,
  p_daily_cap_micro_usd bigint default null, p_mode text default 'live', p_now timestamptz default now()
) returns jsonb language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  w v4.ai_wallet;
  hid bigint;
  tz text;
begin
  if p_amount_micro_usd <= 0 then
    raise exception using errcode = 'P0001', message = 'v4:amount_not_positive';
  end if;
  w := v4.ai_wallet_lock(p_bot_id);
  select timezone into tz from v4.shops where bot_id = p_bot_id;
  if p_daily_cap_micro_usd is not null and v4.ai_spent_today(p_bot_id, p_now) >= p_daily_cap_micro_usd then
    -- Дневной предел: продавцу одно дело в сутки («ИИ сегодня потратил больше обычного»).
    perform v4.open_case(p_bot_id, 'ai_limit', 'day:' || to_char(p_now at time zone tz, 'YYYY-MM-DD'),
                         'ai', null, null, jsonb_build_object('cap_micro_usd', p_daily_cap_micro_usd), p_now);
    return jsonb_build_object('ok', false, 'reason', 'limit_day');
  end if;
  if w.balance_micro_usd < p_amount_micro_usd then
    if w.empty_at is null then
      update v4.ai_wallet set empty_at = p_now, updated_at = p_now where bot_id = p_bot_id;
    end if;
    perform v4.open_case(p_bot_id, 'ai_limit', 'empty:' || to_char(p_now at time zone tz, 'YYYY-MM-DD'),
                         'ai', null, null, jsonb_build_object('balance_micro_usd', w.balance_micro_usd), p_now);
    return jsonb_build_object('ok', false, 'reason', 'wallet_empty');
  end if;
  insert into v4.ai_ledger (bot_id, kind, amount_micro_usd, expires_at, purpose, buyer_id, mode, created_by, created_at)
  values (p_bot_id, 'hold', -p_amount_micro_usd, p_now + interval '5 minutes', p_purpose, p_buyer_id, p_mode, 'ai', p_now)
  returning id into hid;
  update v4.ai_wallet set balance_micro_usd = balance_micro_usd - p_amount_micro_usd, updated_at = p_now
  where bot_id = p_bot_id;
  return jsonb_build_object('ok', true, 'hold_id', hid);
end $$;
-- из 018-ai-wallet.sql
create or replace function v4.ai_close_hold(
  p_bot_id uuid, p_hold_id bigint, p_kind text, p_api_micro_usd bigint, p_markup_bp integer,
  p_created_by text, p_now timestamptz
) returns bigint language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  h v4.ai_ledger;
  total bigint := 0;
  delta bigint;
  w v4.ai_wallet;
begin
  w := v4.ai_wallet_lock(p_bot_id);
  select * into h from v4.ai_ledger where id = p_hold_id and bot_id = p_bot_id and kind = 'hold';
  if not found then raise exception using errcode = 'P0001', message = 'v4:order_not_found'; end if;
  if exists (select 1 from v4.ai_ledger where hold_id = p_hold_id) then
    raise exception using errcode = 'P0001', message = 'v4:append_only';
  end if;
  if p_kind = 'settle' then
    -- Наценка округляется вверх до микродоллара: платформа не теряет дробные доли.
    total := (greatest(p_api_micro_usd, 0) * (10000 + p_markup_bp) + 9999) / 10000;
  end if;
  delta := -h.amount_micro_usd - total;
  insert into v4.ai_ledger (bot_id, kind, amount_micro_usd, api_micro_usd, markup_bp, total_micro_usd,
                            hold_id, purpose, buyer_id, mode, created_by, created_at)
  values (p_bot_id, p_kind, delta,
          case when p_kind = 'settle' then greatest(p_api_micro_usd, 0) end,
          case when p_kind = 'settle' then p_markup_bp end,
          case when p_kind = 'settle' then total end,
          p_hold_id, h.purpose, h.buyer_id, h.mode, p_created_by, p_now);
  update v4.ai_wallet set balance_micro_usd = balance_micro_usd + delta,
    low_at = case when balance_micro_usd + delta <= 1000000 and low_at is null then p_now else low_at end,
    empty_at = case when balance_micro_usd + delta <= 0 and empty_at is null then p_now else empty_at end,
    updated_at = p_now
  where bot_id = p_bot_id;
  return total;
end $$;
-- из 019-product-card.sql
create or replace function v4.cancel_by_buyer(p_bot_id uuid, p_buyer_id uuid, p_order_no bigint)
returns text language plpgsql as $$
declare
  o v4.orders;
begin
  select * into o from v4.orders where bot_id = p_bot_id and no = p_order_no for update;
  if not found or o.buyer_id <> p_buyer_id then return 'not_yours'; end if;
  if o.status <> 'open' then return 'not_open'; end if;
  if exists (select 1 from v4.ledger l where l.order_id = o.id) then return 'paid'; end if;
  if exists (select 1 from v4.receipts r where r.order_id = o.id and r.status = 'waiting') then
    return 'receipt_waiting';
  end if;
  if not v4.close_order(p_bot_id, o.id, 'cancelled', 'Отменил покупатель в чате', 'buyer') then
    return 'not_open';
  end if;
  return 'ok';
end $$;
