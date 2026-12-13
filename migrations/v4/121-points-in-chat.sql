-- v4/121: баллы в чате (этап 9.1 плана 12.12, модуль loyalty).
--
-- Баллы v4 уже были: книга v4.points (002), начисление при полной оплате по
-- points_earn_pct, возврат списанного при отмене и истечении (close_order),
-- перенос остатков v3 (107). Не хватало двух вещей:
--  * покупатель не мог потратить баллы: заказ из чата идёт через предложение
--    (claim_offer) и create_order с p_points = 0, а кнопки «списать» не было;
--  * продавец не мог задать проценты: points_earn_pct/points_redeem_pct стояли 0.
-- Теперь:
--  * order_points — что показать на карточке заказа: баланс, уже списано, сколько
--    можно списать сейчас (не больше баланса, % списания магазина от суммы товаров
--    и суммы заказа без доставки);
--  * apply_points — списать на открытый заказ без денег, ссылки и чека (как промокод):
--    одна запись redeem на заказ (уникальный индекс 002), баланс под блокировкой
--    покупателя, событие «points» в истории заказа с баллами и суммой;
--  * set_points_rates — проценты из панели, 0–100, изменение — событие аудита в панели.
-- Денежные строки не удаляются; книга баллов только дописывается. Схема только v4.

alter table v4.order_events drop constraint if exists order_events_kind_check;
alter table v4.order_events add constraint order_events_kind_check check (kind in (
  'created', 'payment', 'paid', 'overpaid', 'payment_on_closed', 'currency_mismatch',
  'refund', 'chargeback', 'receipt_submitted', 'receipt_accepted', 'receipt_rejected',
  'expired', 'cancelled', 'fulfilled', 'promo', 'gift', 'gift_returned', 'preorder', 'delivery',
  'points'
));

-- Сколько баллов можно списать на заказ сейчас (0 — нельзя) и скидка за них.
create or replace function v4.points_offer(p_bot_id uuid, p_order_id uuid, p_now timestamptz default now())
returns table (balance integer, points integer, discount_minor bigint, locked boolean)
language plpgsql stable security invoker set search_path = v4, pg_temp as $$
declare
  o v4.orders;
  s v4.shops;
  rate numeric;
  cap bigint;
  bal integer;
  pts integer;
begin
  select * into o from v4.orders where id = p_order_id and bot_id = p_bot_id;
  if o.id is null then return; end if;
  select * into s from v4.shops where bot_id = p_bot_id;
  bal := greatest(v4.points_balance(p_bot_id, o.buyer_id), 0);
  locked := o.status <> 'open' or o.is_test or o.points_used > 0
     or v4.order_paid_minor(o.id, o.currency) <> 0
     or exists (select 1 from v4.pay_links l where l.order_id = o.id and l.expires_at > p_now)
     or exists (select 1 from v4.receipts r where r.order_id = o.id and r.status in ('waiting', 'accepted'));
  balance := bal;
  points := 0;
  discount_minor := 0;
  rate := v4.rate(p_bot_id, o.currency);
  if not locked and bal > 0 and coalesce(s.points_redeem_pct, 0) > 0 and rate is not null and rate > 0 then
    cap := least(floor(o.subtotal_minor * s.points_redeem_pct / 100)::bigint,
                 o.total_minor - o.delivery_minor);
    if cap > 0 then
      pts := least(bal, floor(cap / (rate * 100))::integer);
      if pts > 0 then
        points := pts;
        discount_minor := floor(pts * rate * 100)::bigint;
      end if;
    end if;
  end if;
  return next;
end $$;

-- Для карточки заказа: баланс, сколько уже списано на этот заказ и что можно списать.
create or replace function v4.order_points(p_bot_id uuid, p_order_id uuid, p_now timestamptz default now())
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object(
    'balance', f.balance,
    'used', o.points_used,
    'used_minor', o.points_discount_minor,
    'can_points', f.points,
    'can_minor', f.discount_minor)
  from v4.orders o, v4.points_offer(p_bot_id, p_order_id, p_now) f
  where o.id = p_order_id and o.bot_id = p_bot_id
$$;

-- security definer: прямого update суммы заказа у tenant_bot нет (как apply_promo, 047).
create or replace function v4.apply_points(
  p_bot_id uuid, p_order_id uuid, p_by text default 'buyer', p_now timestamptz default now()
) returns jsonb language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  o v4.orders;
  f record;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  select * into o from v4.orders where id = p_order_id and bot_id = p_bot_id for update;
  if o.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if o.points_used > 0 then
    return jsonb_build_object('ok', false, 'reason', 'already', 'points', o.points_used,
                              'discount_minor', o.points_discount_minor);
  end if;
  -- Два заказа одного покупателя одновременно не спишут одни и те же баллы (как create_order).
  perform 1 from v4.buyers where id = o.buyer_id and bot_id = p_bot_id for update;
  select * into f from v4.points_offer(p_bot_id, p_order_id, p_now);
  if f.locked then return jsonb_build_object('ok', false, 'reason', 'locked'); end if;
  if f.points <= 0 then return jsonb_build_object('ok', false, 'reason', 'nothing'); end if;
  insert into v4.points (bot_id, buyer_id, order_id, kind, delta, created_by)
  values (p_bot_id, o.buyer_id, o.id, 'redeem', -f.points, left(coalesce(p_by, 'buyer'), 120))
  on conflict do nothing;
  if not found then return jsonb_build_object('ok', false, 'reason', 'already'); end if;
  update v4.orders
    set points_used = f.points, points_discount_minor = f.discount_minor,
        total_minor = total_minor - f.discount_minor
    where id = o.id and bot_id = p_bot_id returning * into o;
  insert into v4.order_events (bot_id, order_id, kind, detail, created_by)
  values (p_bot_id, o.id, 'points',
          jsonb_build_object('points', f.points, 'discount_minor', f.discount_minor,
                             'currency', o.currency, 'total_minor', o.total_minor),
          left(coalesce(p_by, 'buyer'), 120));
  return jsonb_build_object('ok', true, 'points', f.points, 'discount_minor', f.discount_minor,
                            'total_minor', o.total_minor);
end $$;

-- Проценты из панели продавца. Возвращает сохранённые значения.
create or replace function v4.set_points_rates(p_bot_id uuid, p_earn numeric, p_redeem numeric)
returns jsonb language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  s v4.shops;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if p_earn is null or p_redeem is null or p_earn < 0 or p_earn > 100 or p_redeem < 0 or p_redeem > 100 then
    raise exception using errcode = 'P0001', message = 'v4:points_rate_range';
  end if;
  update v4.shops set points_earn_pct = round(p_earn, 2), points_redeem_pct = round(p_redeem, 2)
    where bot_id = p_bot_id returning * into s;
  if s.bot_id is null then raise exception using errcode = 'P0001', message = 'v4:shop_not_found'; end if;
  return jsonb_build_object('earn_pct', s.points_earn_pct, 'redeem_pct', s.points_redeem_pct);
end $$;

-- Для панели: проценты и сколько баллов у покупателей всего.
create or replace function v4.points_settings(p_bot_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object(
    'earn_pct', s.points_earn_pct,
    'redeem_pct', s.points_redeem_pct,
    'base_currency', s.base_currency,
    'outstanding', coalesce((select sum(delta) from v4.points p where p.bot_id = s.bot_id), 0))
  from v4.shops s where s.bot_id = p_bot_id
$$;

revoke all on function v4.points_offer(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function v4.order_points(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function v4.apply_points(uuid, uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function v4.set_points_rates(uuid, numeric, numeric) from public, anon, authenticated;
revoke all on function v4.points_settings(uuid) from public, anon, authenticated;
grant execute on function v4.points_offer(uuid, uuid, timestamptz) to tenant_bot, service_role;
grant execute on function v4.order_points(uuid, uuid, timestamptz) to tenant_bot, service_role;
grant execute on function v4.apply_points(uuid, uuid, text, timestamptz) to tenant_bot, service_role;
grant execute on function v4.set_points_rates(uuid, numeric, numeric) to tenant_bot, service_role;
grant execute on function v4.points_settings(uuid) to tenant_bot, service_role;

select v4.bump_schema(121);

-- Проверка (должно вернуть 121 и 5 функций):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'v4' and p.proname in ('points_offer', 'order_points', 'apply_points', 'set_points_rates', 'points_settings');
