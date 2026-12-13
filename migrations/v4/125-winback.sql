-- v4/125: возвратные продажи, как в v3 (этап 9.5 плана 12.12, модуль winback).
--
-- В v3 покупателю, который давно не заказывал, уходит серия из двух сообщений: через
-- days1 дней после последнего заказа и, если не вернулся, через days2; в тексте
-- {name} и {promo}; днём по поясу магазина, не старше 180 дней, до 50 за проход;
-- открытый заказ или свежая корзина — «уже вернулся». В v4 этого не было. Теперь:
--  * v4.winback — настройка магазина (вкл., days1 3–365, text1, days2 > days1 или
--    пусто, text2, промокод);
--  * queue_winback — днём (10–20 ч) ставит покупателю уведомление winback с готовым
--    текстом; «один раз» — ключ уведомления winback:<последний заказ>:<шаг>, новый
--    заказ даёт новый ключ, и серия начинается заново, как в v3. Второй шаг — не
--    раньше чем через сутки после первого (в v3 при позднем включении оба уходили
--    подряд). Последний заказ — выданный или оплаченный целиком, не тестовый; не
--    пишем, если после него есть живой заказ, предложение за последние сутки или
--    блокировка;
--  * set_winback / winback_settings — панель, помощник, перенос.
-- Денежные таблицы не меняются. Схема только v4.

create table if not exists v4.winback (
  bot_id uuid primary key,
  enabled boolean not null default false,
  days1 integer not null default 30 check (days1 between 3 and 365),
  text1 text not null check (length(btrim(text1)) between 1 and 1000),
  days2 integer check (days2 is null or (days2 > days1 and days2 <= 365)),
  text2 text not null check (length(btrim(text2)) between 1 and 1000),
  promo text not null default '' check (length(promo) <= 40),
  updated_at timestamptz not null default now()
);
alter table v4.winback enable row level security;
drop policy if exists tenant_isolation on v4.winback;
create policy tenant_isolation on v4.winback for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.winback from public, anon, authenticated, tenant_bot;
grant select on v4.winback to service_role, tenant_bot;

create or replace function v4.set_winback(p_bot_id uuid, p_enabled boolean, p_days1 integer, p_text1 text,
  p_days2 integer, p_text2 text, p_promo text)
returns jsonb language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  w v4.winback;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if not exists (select 1 from v4.shops where bot_id = p_bot_id) then
    raise exception using errcode = 'P0001', message = 'v4:shop_not_found';
  end if;
  if p_days1 is null or p_days1 < 3 or p_days1 > 365
     or (p_days2 is not null and (p_days2 <= p_days1 or p_days2 > 365))
     or length(btrim(coalesce(p_text1, ''))) not between 1 and 1000
     or length(btrim(coalesce(p_text2, ''))) not between 1 and 1000
     or length(coalesce(p_promo, '')) > 40 then
    raise exception using errcode = 'P0001', message = 'v4:winback_bad';
  end if;
  insert into v4.winback (bot_id, enabled, days1, text1, days2, text2, promo)
    values (p_bot_id, coalesce(p_enabled, false), p_days1, btrim(p_text1), p_days2, btrim(p_text2),
            upper(btrim(coalesce(p_promo, ''))))
  on conflict (bot_id) do update set enabled = excluded.enabled, days1 = excluded.days1,
    text1 = excluded.text1, days2 = excluded.days2, text2 = excluded.text2, promo = excluded.promo,
    updated_at = now()
  returning * into w;
  return to_jsonb(w) - 'bot_id';
end $$;

-- Настройка или null (не задавалась — в панели значения по умолчанию, серия выключена).
create or replace function v4.winback_settings(p_bot_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select to_jsonb(w) - 'bot_id' from v4.winback w where w.bot_id = p_bot_id
$$;

-- Текст шага: {name}, {promo}; без промокода строка с {promo} убирается целиком (как в v3).
create or replace function v4.winback_text(p_text text, p_name text, p_promo text)
returns text language sql immutable set search_path = v4, pg_temp as $$
  select btrim(replace(replace(
    (select string_agg(l, E'\n' order by i) from unnest(string_to_array(p_text, E'\n')) with ordinality as t(l, i)
      where coalesce(p_promo, '') <> '' or position('{promo}' in l) = 0),
    '{name}', coalesce(nullif(btrim(p_name), ''), 'Здравствуйте')), '{promo}', coalesce(p_promo, '')))
$$;

create or replace function v4.queue_winback(p_bot_id uuid, p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  s v4.shops;
  w v4.winback;
  h integer;
  r record;
  n integer := 0;
  body text;
begin
  select * into w from v4.winback where bot_id = p_bot_id;
  if w.bot_id is null or not w.enabled then return 0; end if;
  select * into s from v4.shops where bot_id = p_bot_id;
  if s.bot_id is null then return 0; end if;
  h := extract(hour from (p_now at time zone s.timezone))::integer;
  if h < 10 or h >= 20 then return 0; end if;
  for r in
    with last_done as (
      select distinct on (o.buyer_id) o.id as order_id, o.buyer_id, o.created_at
      from v4.orders o
      where o.bot_id = p_bot_id and not o.is_test
        and o.created_at >= p_now - interval '180 days'
        and (o.status = 'fulfilled'
             or (o.status = 'open' and v4.order_paid_minor(o.id, o.currency) >= o.total_minor))
      order by o.buyer_id, o.created_at desc, o.id desc
    ),
    due as (
      select ld.*, b.name,
        (select min((x.params->>'queued_at')::timestamptz) from v4.notifications x
          where x.bot_id = p_bot_id and x.dedupe_key = 'winback:' || ld.order_id::text || ':1') as step1_at
      from last_done ld
      join v4.buyers b on b.id = ld.buyer_id and b.bot_id = p_bot_id
      where not exists (select 1 from v4.orders o2 where o2.bot_id = p_bot_id and o2.buyer_id = ld.buyer_id
                          and o2.created_at > ld.created_at and o2.status not in ('cancelled', 'expired'))
        and not exists (select 1 from v4.offers f where f.bot_id = p_bot_id and f.buyer_id = ld.buyer_id
                          and f.created_at > p_now - interval '1 day')
        and v4.buyer_block(p_bot_id, ld.buyer_id) is null
    )
    select d.*,
      case
        when d.step1_at is null and d.created_at <= p_now - make_interval(days => w.days1) then 1
        when d.step1_at is not null and w.days2 is not null
             and d.created_at <= p_now - make_interval(days => w.days2)
             and d.step1_at <= p_now - interval '1 day' then 2
        else 0
      end as step
    from due d
    order by d.created_at, d.order_id
  loop
    exit when n >= 50;
    continue when r.step = 0;
    body := v4.winback_text(case when r.step = 1 then w.text1 else w.text2 end, r.name, w.promo);
    continue when coalesce(body, '') = '';
    if v4.notify(p_bot_id, 'buyer', 'now', 'winback', 'winback:' || r.order_id::text || ':' || r.step::text,
         null, null, jsonb_build_object('buyer_id', r.buyer_id, 'text', body, 'step', r.step, 'queued_at', p_now)) then
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

revoke all on function v4.set_winback(uuid, boolean, integer, text, integer, text, text) from public, anon, authenticated;
revoke all on function v4.winback_settings(uuid) from public, anon, authenticated;
revoke all on function v4.winback_text(text, text, text) from public, anon, authenticated;
revoke all on function v4.queue_winback(uuid, timestamptz) from public, anon, authenticated;
grant execute on function v4.set_winback(uuid, boolean, integer, text, integer, text, text) to service_role, tenant_bot;
grant execute on function v4.winback_settings(uuid) to service_role, tenant_bot;
grant execute on function v4.winback_text(text, text, text) to service_role, tenant_bot;
grant execute on function v4.queue_winback(uuid, timestamptz) to service_role;

select v4.bump_schema(125);

-- Проверка (должно вернуть 125 и 1):
-- select v4.schema_version();
-- select count(*) from information_schema.tables where table_schema = 'v4' and table_name = 'winback';
