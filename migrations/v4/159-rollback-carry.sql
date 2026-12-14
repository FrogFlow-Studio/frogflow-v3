-- 159: откат магазина с v4 на v3 переносит в v3 то, что v4 приняла после
-- переключения (разбор 06.12, дыра 19; 1.2, 36.19), и сверка баллов при подготовке.
--
-- До сих пор откат (switchMove, src/v4/transfer/move.server.ts) только возвращал флаг
-- обслуживания и отдавал опись: оплаченные в v4 заказы, баллы и продления клуба в v3
-- не попадали, продавец и покупатель видели в v3 картину на момент переключения.
--
-- 1) v4.copy_to_public(p_bot_id, p_since) — копия в public (v3) того, что v4 держит с
--    момента переключения p_since:
--    - покупатели, появившиеся или покупавшие в v4 после переключения: каждый их канал —
--      строка bot_users по ключу v3 (tg_…, ig_…, wa_…, web_<32 hex>); уже существующие
--      ключи не трогаются;
--    - заказы: исполненные (оплаченные) не тестовые заказы — строка orders c тем же
--      номером (занят — номер даёт v3), позиции, оплаты и возвраты из кассы v4 —
--      событиями «Внесено …» и «Возврат …» в истории заказа (zernio_logs, как пишет
--      v3), «оплачено» = сумма кассы, не больше итога; физический заказ без отметки
--      «выдан» — в статусе шага (принят / в работе / готов), его выдаст v3;
--      начисленные v4 баллы — в points_earned, чтобы v3 при выдаче не начислил их снова;
--    - баллы: изменение баланса v4 после переключения (без «migrated») прибавляется к
--      loyalty_points одним атомарным изменением на покупателя (общие с v1 —
--      только прибавлять), ниже нуля не уходит;
--    - клуб: продлённые в v4 перенесённые подписки VIP — новый срок в
--      vip_subscriptions; новые доступы клуба к тарифу v3 — новая активная подписка.
--    Повтор ничего не задваивает: всё перенесённое отмечено в v4.rollback_carry.
--    Чего не перенести (покупатель без ключа v3, товары и клубы, созданные в v4, деньги
--    по неисполненным заказам), функция считает в отчёте — молча не теряется ничего.
-- 2) v4.points_sync_from_public(p_bot_id) — при подготовке переезда (флаг ещё v3)
--    выравнивает баланс перенесённых покупателей v4 с v3 записью «adjust»: баллы,
--    набранные в v3 между подготовками или после отката, при повторном переезде не теряются.
--
-- Схема public не меняется: функции только пишут строки в существующие таблицы v3.
-- Вызывает их операция переезда оператора под сервисной ролью; tenant_bot прав нет.

create table if not exists v4.rollback_carry (
  bot_id uuid not null references v4.shops (bot_id),
  kind text not null check (kind in ('order', 'points')),
  ref text not null check (ref <> ''),
  public_ref text,
  created_at timestamptz not null default now(),
  primary key (bot_id, kind, ref)
);

alter table v4.rollback_carry enable row level security;
revoke all on v4.rollback_carry from public, anon, authenticated, tenant_bot;
grant select, insert, update, delete on v4.rollback_carry to service_role;

-- Ключ покупателя в v3 по каналу v4; null — у v3 такого ключа нет.
create or replace function v4.v3_user_key(p_channel text, p_external_id text) returns text
language sql immutable as $$
  select case
    when p_channel = 'telegram' and p_external_id ~ '^[0-9]+$' then 'tg_' || p_external_id
    when p_channel = 'instagram' then 'ig_' || p_external_id
    when p_channel = 'whatsapp' then 'wa_' || p_external_id
    when p_channel = 'web' and p_external_id ~ '^[0-9a-f]{32}$' then 'web_' || p_external_id
  end;
$$;

-- Главный ключ v3 покупателя v4: тот, из которого он перенесён, иначе первый канал.
create or replace function v4.v3_buyer_key(p_bot_id uuid, p_buyer_id uuid) returns text
language sql stable as $$
  select k from (
    select v4.v3_user_key(c.channel, c.external_id) k, c.created_at
    from v4.buyer_channels c
    where c.bot_id = p_bot_id and c.buyer_id = p_buyer_id
  ) x
  where k is not null
  order by ((md5('v4buyer:' || p_bot_id || ':' || k))::uuid = p_buyer_id) desc, created_at, k
  limit 1;
$$;

create or replace function v4.copy_to_public(p_bot_id uuid, p_since timestamptz) returns jsonb
language plpgsql as $$
declare
  o record;
  r record;
  key text;
  pub_id bigint;
  pub_no bigint;
  last_step text;
  is_physical boolean;
  paid bigint;
  earned integer;
  n_buyers integer := 0;
  n_orders integer := 0;
  n_items integer := 0;
  n_points_buyers integer := 0;
  n_points_total bigint := 0;
  n_club_new integer := 0;
  n_club_extended integer := 0;
  n_no_key integer := 0;
  max_no bigint := 0;
  rc integer;
begin
  if not exists (select 1 from v4.shops where bot_id = p_bot_id) then
    raise exception 'v4:not_found';
  end if;
  if exists (select 1 from v4.orders where bot_id = p_bot_id and status = 'open' and not is_test) then
    raise exception 'v4:open_orders';
  end if;

  -- Покупатели: ключи всех каналов; существующие строки v3 не меняются.
  with ins as (
    insert into public.bot_users (bot_id, user_key, platform, telegram_id, first_name, language_code,
                                  email, zernio_conversation_id, zernio_account_id, loyalty_points)
    select p_bot_id, k.key, k.channel,
      case when k.channel = 'telegram' then k.external_id::bigint end,
      b.name, b.language, b.email, c.conversation_id, c.account_id, 0
    from v4.buyer_channels c
    join v4.buyers b on b.bot_id = c.bot_id and b.id = c.buyer_id
    cross join lateral (select v4.v3_user_key(c.channel, c.external_id) as key, c.channel, c.external_id) k
    where c.bot_id = p_bot_id and k.key is not null
      -- Только те, кто появился или покупал в v4 после переключения (участники VIP из
      -- отдельного бота в покупатели основного не превращаются).
      and (b.created_at >= p_since or c.created_at >= p_since
           or exists (select 1 from v4.orders x where x.bot_id = p_bot_id and x.buyer_id = b.id
                      and not x.is_test and x.created_at >= p_since))
    on conflict (bot_id, user_key) do nothing
    returning 1
  ) select count(*) into n_buyers from ins;

  -- Заказы: исполненные после переключения, ещё не перенесённые.
  for o in
    select x.*, b.name as buyer_name, b.email as buyer_email
    from v4.orders x
    join v4.buyers b on b.bot_id = x.bot_id and b.id = x.buyer_id
    where x.bot_id = p_bot_id and x.status = 'fulfilled' and not x.is_test and x.created_at >= p_since
      and not exists (select 1 from v4.rollback_carry rc
                      where rc.bot_id = p_bot_id and rc.kind = 'order' and rc.ref = x.id::text)
    order by x.no, x.id
  loop
    key := v4.v3_buyer_key(p_bot_id, o.buyer_id);
    if key is null then
      n_no_key := n_no_key + 1;
      continue;
    end if;

    select coalesce(sum(l.amount_minor), 0) into paid from v4.ledger l
    where l.bot_id = p_bot_id and l.book = 'sales' and l.order_id = o.id
      and l.kind in ('payment', 'legacy_unconfirmed', 'refund', 'chargeback');
    select coalesce(sum(p.delta), 0) into earned from v4.points p
    where p.bot_id = p_bot_id and p.order_id = o.id and p.kind in ('earn', 'earn_reversal');
    select exists (select 1 from v4.order_items i join v4.products p on p.bot_id = i.bot_id and p.id = i.product_id
                   where i.bot_id = p_bot_id and i.order_id = o.id and (p.physical or p.track_stock))
      into is_physical;
    select f.step into last_step from v4.fulfillment_steps f
    where f.bot_id = p_bot_id and f.order_id = o.id
    order by f.created_at desc, f.id desc limit 1;

    pub_no := case when exists (select 1 from public.orders po where po.bot_id = p_bot_id and po.order_no = o.no)
                   then null else o.no end;
    insert into public.orders (bot_id, user_key, platform, telegram_id, display_name, country_code,
                               customer_email, total, currency, status, paid_amount, points_used,
                               points_earned, fulfillment_kind, order_no, created_at, admin_note)
    values (p_bot_id, key,
      case left(key, 3) when 'tg_' then 'telegram' when 'ig_' then 'instagram' when 'wa_' then 'whatsapp' else 'web' end,
      case when key like 'tg\_%' then substr(key, 4)::bigint end,
      o.buyer_name, o.country, o.buyer_email,
      o.total_minor / 100.0, o.currency,
      case when not is_physical or last_step = 'handed' then 'delivered'
           when last_step = 'working' then 'in_production'
           when last_step = 'ready' then 'ready'
           else 'accepted' end,
      least(greatest(paid, 0), o.total_minor) / 100.0,
      o.points_used, greatest(earned, 0),
      case when is_physical then 'physical' else 'digital' end,
      pub_no, o.created_at, 'Заказ v4 №' || o.no)
    returning id, order_no into pub_id, pub_no;
    max_no := greatest(max_no, pub_no);

    insert into public.order_items (order_id, bot_id, product_id, product_variant_id, name_snapshot, price_snapshot, quantity)
    select pub_id, p_bot_id,
      (select pp.id from public.products pp where pp.bot_id = p_bot_id and pp.id = coalesce(v.parent_id, i.product_id)),
      (select pv.id from public.product_variants pv where pv.bot_id = p_bot_id and pv.id = i.product_id),
      i.title || coalesce(' · ' || nullif(v.variant_label, ''), ''),
      i.price_minor / 100.0, 1
    from v4.order_items i
    left join v4.products v on v.bot_id = i.bot_id and v.id = i.product_id
    where i.bot_id = p_bot_id and i.order_id = o.id
    order by i.id;
    get diagnostics rc = row_count;
    n_items := n_items + rc;

    -- История заказа в v3: создан, каждая оплата и возврат с суммой и номером платежа.
    insert into public.zernio_logs (bot_id, event_id, event_type, status, payload)
    values (p_bot_id, 'order:' || pub_id || ':placed:v4-' || o.id, 'order.placed', 'event',
            jsonb_build_object('order_id', pub_id, 'actor', 'v4', 'origin_label', 'v4 №' || o.no));
    insert into public.zernio_logs (bot_id, event_id, event_type, status, payload)
    select p_bot_id, 'order:' || pub_id || ':' || ev.kind || ':v4-' || l.id, 'order.' || ev.kind, 'event',
      jsonb_build_object('order_id', pub_id, 'actor', 'v4', 'amount', abs(l.amount_minor) / 100.0,
        'currency', l.currency, 'provider', l.method, 'invId', l.external_ref,
        'source', case when l.method in ('transfer', 'manual', 'legacy') then 'receipt' else 'online' end,
        'reason', case when l.kind = 'chargeback' then 'chargeback' end)
    from v4.ledger l
    cross join lateral (select case when l.amount_minor > 0 then 'payment' else 'refund' end as kind) ev
    where l.bot_id = p_bot_id and l.book = 'sales' and l.order_id = o.id
      and l.kind in ('payment', 'legacy_unconfirmed', 'refund', 'chargeback')
    order by l.id;

    insert into v4.rollback_carry (bot_id, kind, ref, public_ref)
    values (p_bot_id, 'order', o.id::text, pub_id::text);
    n_orders := n_orders + 1;
  end loop;

  if max_no > 0 then
    insert into public.order_counters as oc (bot_id, last_no) values (p_bot_id, max_no)
    on conflict (bot_id) do update set last_no = greatest(oc.last_no, excluded.last_no);
  end if;

  -- Баллы: изменение баланса после переключения, один раз на покупателя и момент переключения.
  for r in
    select p.buyer_id, sum(p.delta)::bigint as delta
    from v4.points p
    where p.bot_id = p_bot_id and p.kind <> 'migrated' and p.created_at >= p_since
    group by p.buyer_id
    having sum(p.delta) <> 0
  loop
    key := v4.v3_buyer_key(p_bot_id, r.buyer_id);
    continue when key is null;
    insert into v4.rollback_carry (bot_id, kind, ref, public_ref)
    values (p_bot_id, 'points', r.buyer_id || '@' || extract(epoch from p_since)::bigint, key)
    on conflict do nothing;
    if found then
      update public.bot_users u
      set loyalty_points = greatest(0, u.loyalty_points + r.delta)
      where u.bot_id = p_bot_id and u.user_key = key;
      n_points_buyers := n_points_buyers + 1;
      n_points_total := n_points_total + r.delta;
    end if;
  end loop;

  -- Клуб: продления перенесённых подписок VIP — новый срок.
  with upd as (
    update public.vip_subscriptions s set expires_at = a.ends_at
    from v4.access a
    where s.bot_id = p_bot_id and a.bot_id = p_bot_id and a.kind = 'club' and a.status = 'active'
      and a.id = (md5('v4access:vip:' || s.id))::uuid and a.ends_at > s.expires_at
    returning 1
  ) select count(*) into n_club_extended from upd;

  -- Новые доступы клуба после переключения к тарифу v3 — подписка VIP (только Telegram).
  with ins as (
    insert into public.vip_subscriptions as vs (id, bot_id, telegram_id, first_name, tariff_id, status,
                                          started_at, expires_at, imported, admin_note)
    select (md5('v4vip:' || a.id))::uuid, p_bot_id, c.external_id::bigint, b.name, a.product_id, 'active',
      a.starts_at, a.ends_at, true, 'Доступ v4'
    from v4.access a
    join v4.buyers b on b.bot_id = a.bot_id and b.id = a.buyer_id
    cross join lateral (
      select bc.external_id from v4.buyer_channels bc
      where bc.bot_id = p_bot_id and bc.buyer_id = a.buyer_id and bc.channel = 'telegram'
        and bc.external_id ~ '^[0-9]+$'
      order by bc.created_at limit 1
    ) c
    where a.bot_id = p_bot_id and a.kind = 'club' and a.status = 'active' and a.source <> 'migration'
      and a.ends_at > now() and a.created_at >= p_since
      and exists (select 1 from public.vip_tariffs t where t.bot_id = p_bot_id and t.id = a.product_id)
    on conflict (id) do update set expires_at = greatest(vs.expires_at, excluded.expires_at)
    returning (xmax = 0) as fresh
  ) select count(*) filter (where fresh) into n_club_new from ins;

  return jsonb_build_object(
    'carried', jsonb_build_object(
      'buyers', n_buyers, 'orders', n_orders, 'items', n_items,
      'points_buyers', n_points_buyers, 'points_total', n_points_total,
      'club_new', n_club_new, 'club_extended', n_club_extended),
    'check', jsonb_build_object(
      -- Покупатель без ключа v3 (например, сайт с другим видом ключа): заказ остался в v4.
      'orders_without_key', n_no_key,
      -- Физический заказ оплачен, не выдан: в v3 он в работе, выдаст продавец.
      'physical_open', (select count(*) from v4.rollback_carry rc
                        join v4.orders x on x.bot_id = rc.bot_id and x.id::text = rc.ref
                        where rc.bot_id = p_bot_id and rc.kind = 'order'
                          and exists (select 1 from v4.order_items i join v4.products p
                                      on p.bot_id = i.bot_id and p.id = i.product_id
                                      where i.bot_id = p_bot_id and i.order_id = x.id and (p.physical or p.track_stock))
                          and coalesce(v4.last_fulfillment_step(p_bot_id, x.id), '') <> 'handed'),
      -- Внесено больше итога: в v3 «оплачено» = итог, переплата видна в истории заказа.
      'overpaid', (select count(*) from v4.rollback_carry rc
                   join v4.orders x on x.bot_id = rc.bot_id and x.id::text = rc.ref
                   where rc.bot_id = p_bot_id and rc.kind = 'order'
                     and (select coalesce(sum(l.amount_minor), 0) from v4.ledger l
                          where l.bot_id = p_bot_id and l.book = 'sales' and l.order_id = x.id
                            and l.kind in ('payment', 'legacy_unconfirmed', 'refund', 'chargeback')) > x.total_minor),
      -- Деньги по заказам, которые в v4 не исполнены (отменены, истекли): в v3 их нет.
      'money_not_fulfilled', (select count(distinct l.order_id) from v4.ledger l
                              join v4.orders x on x.bot_id = l.bot_id and x.id = l.order_id
                              where l.bot_id = p_bot_id and l.book = 'sales' and x.status in ('cancelled', 'expired')
                                and not x.is_test and x.created_at >= p_since),
      -- Товары, созданные в v4: в позициях v3 — без ссылки на товар.
      'products_new', (select count(*) from v4.products v where v.bot_id = p_bot_id and v.created_at >= p_since
                       and not exists (select 1 from public.products pp where pp.bot_id = p_bot_id and pp.id = coalesce(v.parent_id, v.id))),
      -- Доступы клуба v4 без тарифа v3 или без Telegram: в v3 не переносятся.
      'club_not_carried', (select count(*) from v4.access a
                           where a.bot_id = p_bot_id and a.kind = 'club' and a.status = 'active'
                             and a.source <> 'migration' and a.ends_at > now() and a.created_at >= p_since
                             and (not exists (select 1 from public.vip_tariffs t where t.bot_id = p_bot_id and t.id = a.product_id)
                                  or not exists (select 1 from v4.buyer_channels bc where bc.bot_id = p_bot_id
                                                 and bc.buyer_id = a.buyer_id and bc.channel = 'telegram'
                                                 and bc.external_id ~ '^[0-9]+$')))));
end $$;

-- Сверка баллов при подготовке переезда (флаг ещё v3): баланс v4 перенесённого
-- покупателя = loyalty_points в v3; разница — одна запись «adjust». Повтор без
-- изменений в v3 ничего не пишет.
create or replace function v4.points_sync_from_public(p_bot_id uuid) returns integer
language plpgsql as $$
declare
  n integer;
begin
  with diff as (
    select b.id as buyer_id, coalesce(u.loyalty_points, 0)
      - coalesce((select sum(p.delta) from v4.points p where p.bot_id = p_bot_id and p.buyer_id = b.id), 0) as d
    from public.bot_users u
    join v4.buyers b on b.bot_id = p_bot_id and b.id = (md5('v4buyer:' || p_bot_id || ':' || u.user_key))::uuid
    where u.bot_id = p_bot_id and u.user_key ~ '^(ig|tg|wa)_.+'
  ), ins as (
    insert into v4.points (bot_id, buyer_id, kind, delta, note, created_by)
    select p_bot_id, buyer_id, 'adjust', d, 'Сверка с балансом v3', 'points_sync_from_public'
    from diff where d <> 0
    returning 1
  ) select count(*) into n from ins;
  return n;
end $$;

revoke all on function v4.v3_user_key(text, text), v4.v3_buyer_key(uuid, uuid),
  v4.copy_to_public(uuid, timestamptz), v4.points_sync_from_public(uuid)
  from public, anon, authenticated, tenant_bot;
grant execute on function v4.v3_user_key(text, text), v4.v3_buyer_key(uuid, uuid),
  v4.copy_to_public(uuid, timestamptz), v4.points_sync_from_public(uuid) to service_role;

select v4.bump_schema(159);

-- Проверка:
-- select version from v4.schema_version where id;   -- 159
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'v4' and p.proname in ('copy_to_public', 'points_sync_from_public',
--     'v3_user_key', 'v3_buyer_key');   -- 4
-- select count(*) from v4.rollback_carry;   -- 0
