-- v4/047: промокоды (опись 03.12: в v4 нет, нужны AATeach и Копилке, оба PRO).
-- Правила как в v3 (tests/promo-codes.test.ts, core/discounts/promo-once.ts):
-- код без регистра и пробелов по краям; процент считается от суммы и округляется;
-- фиксированная скидка — как есть, но не больше суммы заказа; «один раз на
-- покупателя» — флаг кода; отменённый или просроченный заказ код возвращает
-- (использованием считается только живой заказ).
-- Покупатель вводит код на карточке заказа, пока денег по заказу нет, ссылки шлюза
-- и чека нет: сумма к оплате меняется до того, как её кто-то увидел в оплате.
-- Скидка видна в истории заказа (событие promo с кодом и суммой). Схема только v4.

create table if not exists v4.promo_codes (
  id bigint generated always as identity primary key,
  bot_id uuid not null references v4.shops (bot_id),
  code text not null check (code ~ '^[A-Z0-9_-]{3,32}$'),
  kind text not null check (kind in ('percent', 'fixed')),
  -- percent: 1..100; fixed: сумма в минорных единицах валюты currency.
  value bigint not null check (value > 0),
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  max_uses integer check (max_uses is null or max_uses > 0),
  once_per_buyer boolean not null default false,
  active boolean not null default true,
  expires_at timestamptz,
  created_by text not null,
  created_at timestamptz not null default now(),
  unique (bot_id, code),
  unique (bot_id, id),
  check (kind <> 'percent' or (value <= 100 and currency is null)),
  check (kind <> 'fixed' or currency is not null)
);

create table if not exists v4.promo_uses (
  id bigint generated always as identity primary key,
  bot_id uuid not null,
  promo_id bigint not null,
  order_id uuid not null,
  buyer_id uuid not null,
  discount_minor bigint not null check (discount_minor > 0),
  created_at timestamptz not null default now(),
  unique (order_id),
  foreign key (bot_id, promo_id) references v4.promo_codes (bot_id, id),
  foreign key (bot_id, order_id) references v4.orders (bot_id, id)
);
create index if not exists promo_uses_promo on v4.promo_uses (promo_id);

alter table v4.orders add column if not exists promo_discount_minor bigint not null default 0
  check (promo_discount_minor >= 0);

-- Итог заказа теперь учитывает и скидку промокода.
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'v4.orders'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%total_minor = (subtotal_minor - points_discount_minor)%'
      and pg_get_constraintdef(oid) not like '%promo_discount_minor%'
  loop
    execute format('alter table v4.orders drop constraint %I', c);
  end loop;
  if not exists (select 1 from pg_constraint
                 where conrelid = 'v4.orders'::regclass and conname = 'orders_total_check') then
    alter table v4.orders add constraint orders_total_check
      check (total_minor = subtotal_minor - points_discount_minor - promo_discount_minor);
  end if;
end $$;

-- Событие истории «promo» (код и сумма скидки).
alter table v4.order_events drop constraint if exists order_events_kind_check;
alter table v4.order_events add constraint order_events_kind_check check (kind in (
  'created', 'payment', 'paid', 'overpaid', 'payment_on_closed', 'currency_mismatch',
  'refund', 'chargeback', 'receipt_submitted', 'receipt_accepted', 'receipt_rejected',
  'expired', 'cancelled', 'fulfilled', 'promo'
));

alter table v4.promo_codes enable row level security;
drop policy if exists tenant_isolation on v4.promo_codes;
create policy tenant_isolation on v4.promo_codes for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.promo_codes from public, anon, authenticated, tenant_bot;
grant select, insert on v4.promo_codes to service_role, tenant_bot;
grant update (active) on v4.promo_codes to service_role, tenant_bot;

alter table v4.promo_uses enable row level security;
drop policy if exists tenant_isolation on v4.promo_uses;
create policy tenant_isolation on v4.promo_uses for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.promo_uses from public, anon, authenticated, tenant_bot;
grant select, insert on v4.promo_uses to service_role, tenant_bot;

-- Использования кода: только живые заказы (отменённый и просроченный код вернули).
create or replace function v4.promo_used(p_promo_id bigint, p_buyer_id uuid default null)
returns integer language sql stable security invoker set search_path = v4, pg_temp as $$
  select count(*)::int from v4.promo_uses u join v4.orders o on o.id = u.order_id
  where u.promo_id = p_promo_id and o.status not in ('cancelled', 'expired')
    and (p_buyer_id is null or u.buyer_id = p_buyer_id)
$$;

-- Применить промокод к заказу. Под замком строки кода (лимит использований не
-- превысят два заказа сразу) и строки заказа. Итог:
--  {ok:true, code, discount_minor, total_minor} или {ok:false, reason}:
--  not_found (нет такого или выключен), expired, exhausted (лимит), used (этот
--  покупатель уже брал код «один раз»), currency (фиксированная скидка в другой
--  валюте), already (у заказа уже есть промокод), locked (заказ закрыт, есть
--  деньги, ссылка шлюза или чек), zero (скидка вышла 0).
-- security definer: прямого update суммы заказа у tenant_bot нет, чужой магазин — отказ.
create or replace function v4.apply_promo(
  p_bot_id uuid, p_order_id uuid, p_code text, p_by text, p_now timestamptz default now()
) returns jsonb language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  o v4.orders;
  p v4.promo_codes;
  v_code text := upper(btrim(coalesce(p_code, '')));
  disc bigint;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  select * into p from v4.promo_codes where bot_id = p_bot_id and v4.promo_codes.code = v_code
    for update;
  select * into o from v4.orders where id = p_order_id and bot_id = p_bot_id for update;
  if o.id is null then raise exception using errcode = 'P0001', message = 'v4:order_not_found'; end if;
  if o.promo_discount_minor > 0 then return jsonb_build_object('ok', false, 'reason', 'already'); end if;
  if o.status <> 'open'
     or v4.order_paid_minor(o.id, o.currency) <> 0
     or exists (select 1 from v4.pay_links l where l.order_id = o.id and l.expires_at > p_now)
     or exists (select 1 from v4.receipts r where r.order_id = o.id and r.status in ('waiting', 'accepted')) then
    return jsonb_build_object('ok', false, 'reason', 'locked');
  end if;
  if p.id is null or not p.active then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if p.expires_at is not null and p.expires_at <= p_now then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  if p.max_uses is not null and v4.promo_used(p.id) >= p.max_uses then
    return jsonb_build_object('ok', false, 'reason', 'exhausted');
  end if;
  if p.once_per_buyer and v4.promo_used(p.id, o.buyer_id) > 0 then
    return jsonb_build_object('ok', false, 'reason', 'used');
  end if;
  if p.kind = 'fixed' and p.currency <> o.currency then
    return jsonb_build_object('ok', false, 'reason', 'currency');
  end if;
  disc := case when p.kind = 'percent' then round(o.subtotal_minor * p.value / 100.0)::bigint
               else p.value end;
  disc := least(disc, o.total_minor);
  if disc <= 0 then return jsonb_build_object('ok', false, 'reason', 'zero'); end if;
  update v4.orders set promo_discount_minor = disc, total_minor = total_minor - disc
    where id = o.id returning * into o;
  insert into v4.promo_uses (bot_id, promo_id, order_id, buyer_id, discount_minor)
  values (p_bot_id, p.id, o.id, o.buyer_id, disc);
  insert into v4.order_events (bot_id, order_id, kind, detail, created_by)
  values (p_bot_id, o.id, 'promo',
          jsonb_build_object('code', p.code, 'discount_minor', disc, 'currency', o.currency,
                             'total_minor', o.total_minor), p_by);
  return jsonb_build_object('ok', true, 'code', p.code, 'discount_minor', disc, 'total_minor', o.total_minor);
end $$;

-- Для карточки заказа: можно ли сейчас ввести код (у магазина есть живые коды, заказ
-- открыт, денег, ссылки и чека нет, кода ещё нет) и какой код уже стоит.
create or replace function v4.order_promo(p_bot_id uuid, p_order_id uuid, p_now timestamptz default now())
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object(
    'code', (select c.code from v4.promo_uses u join v4.promo_codes c on c.id = u.promo_id
              where u.order_id = o.id),
    'discount_minor', o.promo_discount_minor,
    'can', o.promo_discount_minor = 0 and o.status = 'open'
      and v4.order_paid_minor(o.id, o.currency) = 0
      and not exists (select 1 from v4.pay_links l where l.order_id = o.id and l.expires_at > p_now)
      and not exists (select 1 from v4.receipts r where r.order_id = o.id and r.status in ('waiting', 'accepted'))
      and exists (select 1 from v4.promo_codes c where c.bot_id = p_bot_id and c.active
                  and (c.expires_at is null or c.expires_at > p_now)))
  from v4.orders o where o.id = p_order_id and o.bot_id = p_bot_id
$$;

-- Коды магазина для панели: с числом живых использований.
create or replace function v4.promo_list(p_bot_id uuid)
returns table (
  id bigint, code text, kind text, value bigint, currency text, max_uses integer,
  once_per_buyer boolean, active boolean, expires_at timestamptz, used integer, created_at timestamptz
) language sql stable security invoker set search_path = v4, pg_temp as $$
  select c.id, c.code, c.kind, c.value, c.currency, c.max_uses, c.once_per_buyer, c.active,
         c.expires_at, v4.promo_used(c.id), c.created_at
  from v4.promo_codes c where c.bot_id = p_bot_id
  order by c.created_at desc, c.id desc
$$;

-- Новый код из панели. Итог {ok:true, id} или {ok:false, reason}: bad (код или
-- сумма не по правилам), taken (такой код у магазина уже есть).
create or replace function v4.create_promo(
  p_bot_id uuid, p_code text, p_kind text, p_value bigint, p_currency text,
  p_max_uses integer, p_once boolean, p_expires_at timestamptz, p_by text
) returns jsonb language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_id bigint;
  -- Валюта фиксированной скидки: указанная или основная валюта магазина.
  v_cur text := coalesce(nullif(upper(btrim(coalesce(p_currency, ''))), ''),
                         (select base_currency from v4.shops where bot_id = p_bot_id));
begin
  if v_code !~ '^[A-Z0-9_-]{3,32}$' or p_kind not in ('percent', 'fixed') or coalesce(p_value, 0) <= 0
     or (p_kind = 'percent' and p_value > 100)
     or (p_kind = 'fixed' and coalesce(v_cur, '') !~ '^[A-Z]{3}$')
     or (p_max_uses is not null and p_max_uses <= 0) then
    return jsonb_build_object('ok', false, 'reason', 'bad');
  end if;
  insert into v4.promo_codes (bot_id, code, kind, value, currency, max_uses, once_per_buyer,
                              expires_at, created_by)
  values (p_bot_id, v_code, p_kind, p_value, case when p_kind = 'fixed' then v_cur end,
          p_max_uses, coalesce(p_once, false), p_expires_at, p_by)
  on conflict (bot_id, code) do nothing
  returning id into v_id;
  if v_id is null then return jsonb_build_object('ok', false, 'reason', 'taken'); end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- Включить или выключить код; false — такого кода у магазина нет.
create or replace function v4.set_promo_active(p_bot_id uuid, p_id bigint, p_active boolean)
returns boolean language sql security invoker set search_path = v4, pg_temp as $$
  with u as (update v4.promo_codes set active = p_active
             where bot_id = p_bot_id and id = p_id returning 1)
  select exists (select 1 from u)
$$;

revoke all on function
  v4.promo_used(bigint, uuid),
  v4.apply_promo(uuid, uuid, text, text, timestamptz),
  v4.order_promo(uuid, uuid, timestamptz),
  v4.promo_list(uuid),
  v4.create_promo(uuid, text, text, bigint, text, integer, boolean, timestamptz, text),
  v4.set_promo_active(uuid, bigint, boolean)
  from public, anon, authenticated;
grant execute on function
  v4.promo_used(bigint, uuid),
  v4.apply_promo(uuid, uuid, text, text, timestamptz),
  v4.order_promo(uuid, uuid, timestamptz),
  v4.promo_list(uuid),
  v4.create_promo(uuid, text, text, bigint, text, integer, boolean, timestamptz, text),
  v4.set_promo_active(uuid, bigint, boolean)
  to service_role, tenant_bot;

-- Проверка (должна вернуть 6 и 2):
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('promo_used', 'apply_promo', 'order_promo', 'promo_list',
--    'create_promo', 'set_promo_active');
-- select count(*) from information_schema.tables where table_schema = 'v4'
--  and table_name in ('promo_codes', 'promo_uses');
