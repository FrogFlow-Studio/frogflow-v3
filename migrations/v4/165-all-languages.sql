-- v4/165: «Все языки» за ×N, как в v3 (находка 14.12, сверка с живыми магазинами).
--
-- В v3 модуль multi_language с настройкой delivery_lang_timing = "before" спрашивает
-- до оформления язык материалов или «Все языки ×N»: цифровой товар стоит ×N по
-- числу языков, на которых у ЭТОГО товара есть файлы, и покупатель получает все.
-- У живых магазинов 14.12 так куплено 14 заказов у двух магазинов. В v4 покупатель
-- получал файлы только на языке оформления. Теперь:
--  * v4.shops.all_langs_offer — продавец предлагает «Все языки» (по умолчанию нет);
--  * v4.orders.all_langs и v4.order_items.langs_factor — выбор и множитель строки;
--  * v4.access.all_langs — доступ с файлами на всех языках; ставится триггером
--    из заказа, перенос из v3 — carry_all_langs_from_public;
--  * order_all_langs — что предложить в карточке заказа, set_all_langs — включить или
--    выключить, пока заказ открыт, не оплачен и без скидок; событие «all_langs» в
--    истории заказа с суммой;
--  * cabinet_files: доступ с all_langs показывает файлы на всех языках.
-- Схема public не меняется (читается только при переносе). Файлы 001–164 не меняем.

alter table v4.shops add column if not exists all_langs_offer boolean not null default false;
alter table v4.orders add column if not exists all_langs boolean not null default false;
alter table v4.order_items add column if not exists langs_factor integer not null default 1
  check (langs_factor between 1 and 4);
alter table v4.access add column if not exists all_langs boolean not null default false;

alter table v4.order_events drop constraint if exists order_events_kind_check;
alter table v4.order_events add constraint order_events_kind_check check (kind in (
  'created', 'payment', 'paid', 'overpaid', 'payment_on_closed', 'currency_mismatch',
  'refund', 'chargeback', 'receipt_submitted', 'receipt_accepted', 'receipt_rejected',
  'expired', 'cancelled', 'fulfilled', 'promo', 'gift', 'gift_returned', 'preorder', 'delivery',
  'points', 'restock', 'all_langs'
));

-- Языки, на которых у товара есть действующие файлы (свои, а нет своих — родителя).
create or replace function v4.material_langs(p_bot_id uuid, p_product_id uuid)
returns text[] language sql stable security invoker set search_path = v4, pg_temp as $$
  with own as (
    select f.language from v4.product_files f
    where f.bot_id = p_bot_id and f.product_id = p_product_id and f.removed_at is null),
  par as (
    select f.language from v4.products p
    join v4.product_files f on f.bot_id = p.bot_id and f.product_id = p.parent_id and f.removed_at is null
    where p.bot_id = p_bot_id and p.id = p_product_id and not exists (select 1 from own))
  select coalesce(array_agg(distinct l order by l), '{}'::text[])
  from (select language as l from own union all select language from par) x
  where l in ('ru', 'kk', 'en', 'uz')
$$;

-- Что показать в карточке заказа. can — кнопку можно нажать сейчас.
create or replace function v4.order_all_langs(p_bot_id uuid, p_order_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = v4, pg_temp as $$
declare
  o v4.orders;
  offer boolean;
  langs text[] := '{}';
  extra bigint := 0;
  r record;
begin
  select * into o from v4.orders where bot_id = p_bot_id and id = p_order_id;
  if not found then return null; end if;
  select s.all_langs_offer into offer from v4.shops s where s.bot_id = p_bot_id;
  for r in
    select oi.price_minor, oi.langs_factor, v4.material_langs(p_bot_id, oi.product_id) as ls
    from v4.order_items oi join v4.products p on p.bot_id = oi.bot_id and p.id = oi.product_id
    where oi.bot_id = p_bot_id and oi.order_id = p_order_id and p.kind = 'file' and not p.physical
  loop
    if cardinality(r.ls) > 1 then
      langs := array(select distinct x from unnest(langs || r.ls) x order by x);
      extra := extra + (r.price_minor / r.langs_factor) * (cardinality(r.ls) - 1);
    end if;
  end loop;
  return jsonb_build_object(
    'on', o.all_langs,
    'langs', to_jsonb(langs),
    'extra_minor', extra,
    'currency', o.currency,
    'can', (coalesce(offer, false) or o.all_langs) and o.status = 'open' and cardinality(langs) > 1
      and v4.order_paid_minor(o.id, o.currency) = 0
      and o.points_discount_minor = 0 and o.promo_discount_minor = 0 and o.gift_discount_minor = 0);
end $$;

-- Включить или выключить «Все языки» у заказа. Ответ: ok, off (магазин не
-- предлагает), nothing (нет товара на нескольких языках), paid, discounted, closed,
-- not_found. Повтор того же выбора — ok без события.
create or replace function v4.set_all_langs(p_bot_id uuid, p_order_id uuid, p_on boolean, p_by text)
returns text language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  o v4.orders;
  r record;
  n integer;
  delta bigint := 0;
  goods bigint;
  fee bigint;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  select * into o from v4.orders where bot_id = p_bot_id and id = p_order_id for update;
  if not found then return 'not_found'; end if;
  if o.all_langs = coalesce(p_on, false) then return 'ok'; end if;
  if p_on and not coalesce((select s.all_langs_offer from v4.shops s where s.bot_id = p_bot_id), false) then
    return 'off';
  end if;
  if o.status <> 'open' then return 'closed'; end if;
  if v4.order_paid_minor(o.id, o.currency) <> 0 then return 'paid'; end if;
  if o.points_discount_minor <> 0 or o.promo_discount_minor <> 0 or o.gift_discount_minor <> 0 then
    return 'discounted';
  end if;
  for r in
    select oi.id, oi.price_minor, oi.langs_factor, v4.material_langs(p_bot_id, oi.product_id) as ls
    from v4.order_items oi join v4.products p on p.bot_id = oi.bot_id and p.id = oi.product_id
    where oi.bot_id = p_bot_id and oi.order_id = p_order_id and p.kind = 'file' and not p.physical
    order by oi.id
  loop
    if p_on then
      n := cardinality(r.ls);
      if n > 1 and r.langs_factor = 1 then
        update v4.order_items set price_minor = price_minor * n, langs_factor = n where id = r.id;
        delta := delta + r.price_minor * (n - 1);
      end if;
    elsif r.langs_factor > 1 then
      update v4.order_items set price_minor = price_minor / langs_factor, langs_factor = 1 where id = r.id;
      delta := delta - (r.price_minor - r.price_minor / r.langs_factor);
    end if;
  end loop;
  if p_on and delta = 0 then return 'nothing'; end if;
  -- Бесплатная доставка от суммы (141, 148): порог считается по товарам.
  fee := o.delivery_minor;
  if o.delivery_free_at_minor is not null and o.delivery_zone_minor is not null then
    goods := o.subtotal_minor + delta;
    fee := case when goods >= o.delivery_free_at_minor then 0 else o.delivery_zone_minor end;
  end if;
  update v4.orders set
    all_langs = coalesce(p_on, false),
    subtotal_minor = subtotal_minor + delta,
    total_minor = total_minor + delta - delivery_minor + fee,
    delivery_minor = fee
  where id = o.id;
  insert into v4.order_events (bot_id, order_id, kind, detail, created_by)
  values (p_bot_id, o.id, 'all_langs',
          jsonb_build_object('on', coalesce(p_on, false), 'amount_minor', delta, 'currency', o.currency,
                             'total_minor', o.total_minor + delta - o.delivery_minor + fee)
          || case when fee is distinct from o.delivery_minor
                  then jsonb_build_object('delivery_minor', fee) else '{}'::jsonb end,
          coalesce(nullif(btrim(p_by), ''), 'system'));
  return 'ok';
end $$;

-- Доступ по заказу «Все языки» — тоже на всех языках.
create or replace function v4.access_all_langs() returns trigger
language plpgsql security definer set search_path = v4, pg_temp as $$
begin
  if new.order_id is not null and not new.all_langs then
    select o.all_langs into new.all_langs from v4.orders o
    where o.bot_id = new.bot_id and o.id = new.order_id;
    new.all_langs := coalesce(new.all_langs, false);
  end if;
  return new;
end $$;

drop trigger if exists access_all_langs on v4.access;
create trigger access_all_langs before insert on v4.access
  for each row execute function v4.access_all_langs();

-- Кабинет — как 079, но доступ «Все языки» показывает файлы на всех языках.
create or replace function v4.cabinet_files(p_bot_id uuid, p_token_sha256 text, p_now timestamptz default now())
returns table (access_id uuid, title text, kind text, ends_at timestamptz, language text,
               file_id uuid, file_name text)
language plpgsql as $$
declare
  l v4.cabinet_links;
  lang text;
begin
  update v4.cabinet_links cl set last_used_at = p_now
  where cl.token_sha256 = lower(p_token_sha256) and cl.bot_id = p_bot_id and cl.expires_at > p_now
  returning * into l;
  if not found then return; end if;
  select coalesce(b.language, 'ru') into lang from v4.buyers b where b.bot_id = p_bot_id and b.id = l.buyer_id;
  return query
  select a.id, coalesce(par.title, p.title) || coalesce(' · ' || p.variant_label, ''), a.kind, a.ends_at, lang,
         f.id, f.file_name
  from v4.access a
  join v4.products p on p.id = a.product_id
  left join v4.products par on par.id = p.parent_id
  left join lateral (
    select * from v4.files_for(p_bot_id, a.product_id, lang) where not a.all_langs
    union all
    select * from v4.files_for(p_bot_id, p.parent_id, lang)
    where not a.all_langs and p.parent_id is not null
      and not exists (select 1 from v4.product_files x
                      where x.bot_id = p_bot_id and x.product_id = a.product_id and x.removed_at is null)
    union all
    select x.* from v4.product_files x
    where a.all_langs and x.bot_id = p_bot_id and x.removed_at is null
      and (x.product_id = a.product_id
           or (p.parent_id is not null and x.product_id = p.parent_id
               and not exists (select 1 from v4.product_files y
                               where y.bot_id = p_bot_id and y.product_id = a.product_id and y.removed_at is null)))
  ) f on true
  where a.bot_id = p_bot_id and a.buyer_id = l.buyer_id and a.status = 'active'
    and (a.ends_at is null or a.ends_at > p_now)
  order by a.created_at desc, a.id, f.language nulls first, f.sort, f.id;
end $$;

-- Продавец: предлагать ли «Все языки».
create or replace function v4.set_all_langs_offer(p_bot_id uuid, p_on boolean)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  update v4.shops set all_langs_offer = coalesce(p_on, false) where bot_id = p_bot_id;
  if not found then raise exception using errcode = 'P0001', message = 'v4:shop_not_found'; end if;
  return coalesce(p_on, false);
end $$;

create or replace function v4.all_langs_offer(p_bot_id uuid)
returns boolean language sql stable security invoker set search_path = v4, pg_temp as $$
  select coalesce((select all_langs_offer from v4.shops where bot_id = p_bot_id), false)
$$;

-- Перенос из v3: выданные позиции заказов «Все языки» (delivery_lang_choice = 'all')
-- открывают все языки. id доступа — как в copy_from_public (107). Повтор безопасен.
create or replace function v4.carry_all_langs_from_public(p_bot_id uuid) returns integer
language plpgsql as $$
declare
  n integer;
begin
  update v4.access a set all_langs = true
  from public.order_items i
  join public.orders o on o.id = i.order_id and o.bot_id = p_bot_id
  where o.status = 'delivered' and o.delivery_lang_choice = 'all'
    and a.bot_id = p_bot_id and a.id = (md5('v4access:item:' || i.id))::uuid and not a.all_langs;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function v4.material_langs(uuid, uuid), v4.order_all_langs(uuid, uuid),
  v4.set_all_langs(uuid, uuid, boolean, text), v4.set_all_langs_offer(uuid, boolean),
  v4.all_langs_offer(uuid) from public, anon, authenticated;
grant execute on function v4.material_langs(uuid, uuid), v4.order_all_langs(uuid, uuid),
  v4.set_all_langs(uuid, uuid, boolean, text), v4.set_all_langs_offer(uuid, boolean),
  v4.all_langs_offer(uuid) to service_role, tenant_bot;
revoke all on function v4.carry_all_langs_from_public(uuid) from public, anon, authenticated, tenant_bot;
grant execute on function v4.carry_all_langs_from_public(uuid) to service_role;
revoke all on function v4.access_all_langs() from public, anon, authenticated;

select v4.bump_schema(165);

-- Проверка (должно вернуть 165, 6 функций и false у любого магазина):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('material_langs', 'order_all_langs', 'set_all_langs',
--    'set_all_langs_offer', 'all_langs_offer', 'carry_all_langs_from_public');
-- select all_langs_offer from v4.shops limit 1;
