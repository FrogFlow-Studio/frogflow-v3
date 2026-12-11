-- «Пригласи друга» в v4 до конца, как в v3 (core/referrals): находка 06.12 —
-- друг по ссылке ref_<id> записывался (078), но награды не получал никто, а
-- своей ссылки покупатель взять не мог. Теперь:
--   referral_join   — новый покупатель по ссылке: запись и его промокод WELCOME-…
--                     (один раз, только если заказов у него ещё не было);
--   referral_reward — первая выданная покупка друга после ссылки: пригласившему
--                     промокод REF-… и сообщение; ставится один раз (pending →
--                     rewarded условным обновлением), повтор события ничего не даёт;
--   referral_stats  — сколько друзей пришло и купили, для ответа покупателю.
-- Скидка — процент продавца, запомненный при записи (настройка v3
-- referral_discount_percent, по умолчанию 10).
--
-- Решение 2 (002): деньги и их следы не удаляются — у подарочных кодов,
-- приглашений и бонусов delete у ролей приложения снимается (077 его давал,
-- код им не пользовался).

alter table v4.referrals
  add column if not exists status text not null default 'pending'
    check (status in ('pending', 'rewarded')),
  add column if not exists percent integer check (percent between 1 and 100),
  add column if not exists welcome_code text,
  add column if not exists reward_code text,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists rewarded_at timestamptz;

revoke delete on v4.gift_codes, v4.gift_redemptions, v4.referrals, v4.referral_bonuses
  from service_role, tenant_bot;

create or replace function v4.referral_code(p_prefix text, p_bot_id uuid, p_friend_id uuid)
returns text language sql immutable as $$
  select p_prefix || '-' || upper(substr(md5(p_bot_id::text || ':' || p_friend_id::text || ':' || p_prefix), 1, 6))
$$;

create or replace function v4.referral_join(
  p_bot_id uuid, p_friend_id uuid, p_channel text, p_external_id text, p_percent integer
) returns text language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  v_referrer uuid;
  v_code text;
  v_pct integer := case when p_percent between 1 and 100 then p_percent else 10 end;
  r jsonb;
begin
  select c.buyer_id into v_referrer from v4.buyer_channels c
  where c.bot_id = p_bot_id and c.channel = p_channel and c.external_id = p_external_id;
  if v_referrer is null or v_referrer = p_friend_id then return null; end if;
  -- Давний покупатель «другом» не становится: иначе двое постоянных обменялись бы
  -- ссылками и забрали обе награды (v3, registerReferral).
  if exists (select 1 from v4.orders where bot_id = p_bot_id and buyer_id = p_friend_id) then
    return null;
  end if;
  insert into v4.referrals (bot_id, friend_id, referrer_id, percent)
  values (p_bot_id, p_friend_id, v_referrer, v_pct)
  on conflict do nothing;
  if not found then return null; end if;
  v_code := v4.referral_code('WELCOME', p_bot_id, p_friend_id);
  r := v4.create_promo(p_bot_id, v_code, 'percent', v_pct, null, 1, true, null, 'referral');
  if r->>'ok' <> 'true' and r->>'reason' <> 'taken' then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  update v4.referrals set welcome_code = v_code
  where bot_id = p_bot_id and friend_id = p_friend_id;
  return v_code;
end $$;

create or replace function v4.referral_reward(p_bot_id uuid, p_order_id uuid)
returns void language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  v_buyer uuid;
  v_at timestamptz;
  ref v4.referrals;
  v_code text;
  r jsonb;
begin
  select buyer_id, created_at into v_buyer, v_at from v4.orders
  where id = p_order_id and bot_id = p_bot_id;
  if v_buyer is null then return; end if;
  update v4.referrals set status = 'rewarded', rewarded_at = now()
  where bot_id = p_bot_id and friend_id = v_buyer and status = 'pending' and created_at <= v_at
  returning * into ref;
  if not found then return; end if;
  v_code := v4.referral_code('REF', p_bot_id, ref.friend_id);
  r := v4.create_promo(p_bot_id, v_code, 'percent', coalesce(ref.percent, 10), null, 1, true, null,
                       'referral');
  if r->>'ok' <> 'true' and r->>'reason' <> 'taken' then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  update v4.referrals set reward_code = v_code
  where bot_id = p_bot_id and friend_id = ref.friend_id;
  perform v4.notify(p_bot_id, 'buyer', 'now', 'referral_reward',
    'referral_reward:' || ref.friend_id::text, null, null,
    jsonb_build_object('buyer_id', ref.referrer_id, 'code', v_code,
                       'percent', coalesce(ref.percent, 10)));
end $$;

create or replace function v4.referral_stats(p_bot_id uuid, p_buyer_id uuid)
returns table (came integer, bought integer)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select count(*)::integer, count(*) filter (where status = 'rewarded')::integer
  from v4.referrals where bot_id = p_bot_id and referrer_id = p_buyer_id
$$;

-- Выдача: цифровой заказ закрывает grant_access (событие fulfilled), вещь — шаг
-- «передан» (handed). Оба пути зовут одну награду; она сама следит за «один раз».
create or replace function v4.referral_on_order_event() returns trigger language plpgsql as $$
begin
  if new.kind = 'fulfilled' then perform v4.referral_reward(new.bot_id, new.order_id); end if;
  return null;
end $$;
create or replace function v4.referral_on_handed() returns trigger language plpgsql as $$
begin
  if new.step = 'handed' then perform v4.referral_reward(new.bot_id, new.order_id); end if;
  return null;
end $$;
drop trigger if exists order_events_referral on v4.order_events;
create trigger order_events_referral after insert on v4.order_events
  for each row execute function v4.referral_on_order_event();
drop trigger if exists fulfillment_steps_referral on v4.fulfillment_steps;
create trigger fulfillment_steps_referral after insert on v4.fulfillment_steps
  for each row execute function v4.referral_on_handed();

revoke all on function
  v4.referral_code(text, uuid, uuid),
  v4.referral_join(uuid, uuid, text, text, integer),
  v4.referral_reward(uuid, uuid),
  v4.referral_stats(uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  v4.referral_code(text, uuid, uuid),
  v4.referral_join(uuid, uuid, text, text, integer),
  v4.referral_reward(uuid, uuid),
  v4.referral_stats(uuid, uuid)
  to service_role, tenant_bot;

select v4.bump_schema(95);

-- Проверка (должно вернуть 95 и 4):
-- select v4.schema_version();
-- select count(*) from pg_proc where proname in ('referral_code', 'referral_join', 'referral_reward', 'referral_stats') and pronamespace = 'v4'::regnamespace;
