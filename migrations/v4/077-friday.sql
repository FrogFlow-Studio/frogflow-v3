-- Пятница 11 декабря: сертификат гасится один раз, реферальный бонус —
-- только после оплаты и один на заказ. Схема только v4. Файлы 001–076 не меняются.

create table if not exists v4.gift_codes (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null references v4.shops (bot_id),
  code text not null check (code <> ''),
  face_minor bigint not null check (face_minor > 0),
  balance_minor bigint not null check (balance_minor >= 0 and balance_minor <= face_minor),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  buyer_id uuid,
  unique (bot_id, id),
  unique (bot_id, code),
  foreign key (bot_id, buyer_id) references v4.buyers (bot_id, id)
);

create table if not exists v4.gift_redemptions (
  id bigint generated always as identity primary key,
  bot_id uuid not null,
  code_id uuid not null unique,
  order_id uuid not null,
  amount_minor bigint not null check (amount_minor > 0),
  created_at timestamptz not null default now(),
  foreign key (bot_id, code_id) references v4.gift_codes (bot_id, id),
  foreign key (bot_id, order_id) references v4.orders (bot_id, id)
);

create table if not exists v4.referrals (
  bot_id uuid not null,
  friend_id uuid not null,
  referrer_id uuid not null,
  primary key (bot_id, friend_id),
  foreign key (bot_id, friend_id) references v4.buyers (bot_id, id),
  foreign key (bot_id, referrer_id) references v4.buyers (bot_id, id),
  check (friend_id <> referrer_id)
);

create table if not exists v4.referral_bonuses (
  bot_id uuid not null,
  order_id uuid not null,
  referrer_id uuid not null,
  amount_minor bigint not null check (amount_minor > 0),
  primary key (bot_id, order_id),
  foreign key (bot_id, order_id) references v4.orders (bot_id, id),
  foreign key (bot_id, referrer_id) references v4.buyers (bot_id, id)
);

alter table v4.gift_codes enable row level security;
alter table v4.gift_redemptions enable row level security;
alter table v4.referrals enable row level security;
alter table v4.referral_bonuses enable row level security;
create policy tenant_isolation on v4.gift_codes for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
create policy tenant_isolation on v4.gift_redemptions for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
create policy tenant_isolation on v4.referrals for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
create policy tenant_isolation on v4.referral_bonuses for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.gift_codes, v4.gift_redemptions, v4.referrals, v4.referral_bonuses
  from public, anon, authenticated;
grant select, insert, update, delete on v4.gift_codes, v4.gift_redemptions, v4.referrals, v4.referral_bonuses
  to service_role, tenant_bot;

create or replace function v4.issue_gift(
  p_bot_id uuid, p_code text, p_face_minor bigint, p_currency text, p_buyer_id uuid
) returns uuid language plpgsql security invoker set search_path = v4, pg_temp as $$
declare id uuid;
begin
  if coalesce(p_code, '') = '' or p_face_minor is null or p_face_minor <= 0 then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  insert into v4.gift_codes (bot_id, code, face_minor, balance_minor, currency, buyer_id)
  values (p_bot_id, p_code, p_face_minor, p_face_minor, p_currency, p_buyer_id)
  on conflict (bot_id, code) do nothing
  returning gift_codes.id into id;
  return id;
end $$;

create or replace function v4.redeem_gift(
  p_bot_id uuid, p_code text, p_order_id uuid, p_buyer_id uuid
) returns bigint language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  c v4.gift_codes%rowtype;
  wrote integer;
begin
  select * into c from v4.gift_codes
  where bot_id = p_bot_id and code = p_code
  for update;
  if not found or c.balance_minor <= 0 then return 0; end if;
  if c.buyer_id is not null and c.buyer_id <> p_buyer_id then return 0; end if;
  insert into v4.gift_redemptions (bot_id, code_id, order_id, amount_minor)
  values (p_bot_id, c.id, p_order_id, c.balance_minor)
  on conflict (code_id) do nothing;
  get diagnostics wrote = row_count;
  if wrote <> 1 then return 0; end if;
  update v4.gift_codes set balance_minor = 0 where id = c.id and bot_id = p_bot_id;
  return c.balance_minor;
end $$;

create or replace function v4.save_referral(p_bot_id uuid, p_friend_id uuid, p_referrer_id uuid)
returns boolean language sql security invoker set search_path = v4, pg_temp as $$
  insert into v4.referrals (bot_id, friend_id, referrer_id)
  values (p_bot_id, p_friend_id, p_referrer_id)
  on conflict do nothing
  returning true
$$;

create or replace function v4.grant_referral_bonus(
  p_bot_id uuid, p_order_id uuid, p_bonus_minor bigint
) returns bigint language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  paid bigint;
  who uuid;
  referrer uuid;
  wrote integer;
begin
  if p_bonus_minor is null or p_bonus_minor <= 0 then return 0; end if;
  select m.paid_minor, o.buyer_id into paid, who
  from v4.orders o
  join v4.order_money m on m.order_id = o.id and m.bot_id = o.bot_id
  where o.id = p_order_id and o.bot_id = p_bot_id;
  if paid is null or paid <= 0 then return 0; end if;
  select r.referrer_id into referrer from v4.referrals r
  where r.bot_id = p_bot_id and r.friend_id = who;
  if referrer is null then return 0; end if;
  insert into v4.referral_bonuses (bot_id, order_id, referrer_id, amount_minor)
  values (p_bot_id, p_order_id, referrer, p_bonus_minor)
  on conflict do nothing;
  get diagnostics wrote = row_count;
  if wrote <> 1 then return 0; end if;
  return p_bonus_minor;
end $$;

revoke all on function v4.issue_gift(uuid, text, bigint, text, uuid) from public, anon, authenticated;
revoke all on function v4.redeem_gift(uuid, text, uuid, uuid) from public, anon, authenticated;
revoke all on function v4.save_referral(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function v4.grant_referral_bonus(uuid, uuid, bigint) from public, anon, authenticated;
grant execute on function v4.issue_gift(uuid, text, bigint, text, uuid) to service_role, tenant_bot;
grant execute on function v4.redeem_gift(uuid, text, uuid, uuid) to service_role, tenant_bot;
grant execute on function v4.save_referral(uuid, uuid, uuid) to service_role, tenant_bot;
grant execute on function v4.grant_referral_bonus(uuid, uuid, bigint) to service_role, tenant_bot;

-- Проверка (должна вернуть 4):
-- select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
--  where n.nspname = 'v4' and c.relname in
--    ('gift_codes','gift_redemptions','referrals','referral_bonuses');
