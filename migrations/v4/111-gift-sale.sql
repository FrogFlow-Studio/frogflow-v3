-- v4/111: продажа подарочного сертификата магазином на v4 (разбор 06.12, 19.6).
-- Только схема v4, public не трогается. На боевую базу ставит отдельное «да».
--
-- До 111 сертификат v4 выпускал только продавец (issue_gift), а сайт продавал
-- сертификаты только путём v3 (legacySalesOpen), который магазину на v4 закрыт.
-- Теперь сертификат — товар вида 'gift' с ценой = номиналом. Его покупают как
-- любой товар (сайт, Mini App, чат); когда оплата закрыла заказ, выдача
-- (grant_access_for_order) пишет код в gift_codes на сумму позиции в валюте
-- заказа и ставит покупателю уведомление с кодом. Повтор выдачи второго кода
-- не даёт (ключ — позиция заказа). Возврат, после которого заказ не оплачен,
-- обнуляет остаток кода этого заказа; потраченная часть — дело продавца.

alter table v4.products drop constraint if exists products_kind_check;
alter table v4.products add constraint products_kind_check check (kind in ('file', 'club', 'gift'));
-- Сертификат — не вещь и без склада.
alter table v4.products add constraint products_gift_plain
  check (kind <> 'gift' or (not physical and not track_stock));

alter table v4.gift_codes
  add column if not exists order_id uuid,
  add column if not exists order_item_id bigint unique;
alter table v4.gift_codes add constraint gift_codes_order
  foreign key (bot_id, order_id) references v4.orders (bot_id, id);

-- Код: 10 знаков без похожих (0/O, 1/I), уникален в магазине.
create or replace function v4.new_gift_code(p_bot_id uuid) returns text
language plpgsql volatile as $$
declare
  abc constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  c text;
begin
  loop
    select string_agg(substr(abc, 1 + floor(random() * length(abc))::int, 1), '')
      into c from generate_series(1, 10);
    exit when not exists (select 1 from v4.gift_codes g where g.bot_id = p_bot_id and g.code = c);
  end loop;
  return c;
end $$;

drop function if exists v4.save_product(uuid, text, text, bigint, text, uuid, boolean, boolean);
create or replace function v4.save_product(
  p_bot_id uuid, p_title text, p_kind text, p_price_minor bigint,
  p_description text default null, p_product_id uuid default null,
  p_track_stock boolean default false, p_physical boolean default null
) returns uuid language plpgsql as $$
declare
  pid uuid;
begin
  if p_kind not in ('file', 'club', 'gift') or coalesce(p_title, '') = '' or p_price_minor is null or p_price_minor < 0 then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  -- Сертификат — номинал больше нуля, не вещь и без склада.
  if p_kind = 'gift' and (p_price_minor = 0 or coalesce(p_track_stock, false) or coalesce(p_physical, false)) then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  if p_product_id is null then
    insert into v4.products (bot_id, title, kind, base_price_minor, description, track_stock, physical)
    values (p_bot_id, p_title, p_kind, p_price_minor, p_description, p_track_stock,
            coalesce(p_physical, false))
    returning id into pid;
    return pid;
  end if;
  update v4.products set title = p_title, description = p_description,
    base_price_minor = p_price_minor, track_stock = p_track_stock,
    physical = coalesce(p_physical, physical)
   where id = p_product_id and bot_id = p_bot_id
   returning id into pid;
  if pid is null then raise exception using errcode = 'P0001', message = 'v4:product_not_found'; end if;
  return pid;
end $$;

-- Выдача по оплаченному заказу: как в 004, плюс сертификат.
create or replace function v4.grant_access_for_order(p_bot_id uuid, p_order_id uuid, p_created_by text)
returns integer language plpgsql as $$
declare
  o v4.orders;
  it record;
  aid uuid;
  gid uuid;
  st timestamptz;
  n integer := 0;
begin
  select * into o from v4.orders where id = p_order_id and bot_id = p_bot_id;
  if not found then raise exception using errcode = 'P0001', message = 'v4:order_not_found'; end if;
  if o.status <> 'open' then return 0; end if;
  for it in
    select oi.id as item_id, p.id as product_id, p.kind, p.term, v4.club_root(p.id) as root,
           oi.price_minor, oi.title
    from v4.order_items oi join v4.products p on p.id = oi.product_id
    where oi.order_id = o.id order by oi.id
  loop
    if it.kind = 'gift' then
      -- Проданный сертификат (19.6): код на номинал позиции в валюте заказа.
      -- Один на позицию; код получает покупатель, гасит кто угодно с кодом.
      if it.price_minor > 0 then
        insert into v4.gift_codes (bot_id, code, face_minor, balance_minor, currency, buyer_id,
                                   order_id, order_item_id)
        values (p_bot_id, v4.new_gift_code(p_bot_id), it.price_minor, it.price_minor, o.currency,
                null, o.id, it.item_id)
        on conflict (order_item_id) do nothing
        returning id into gid;
        if gid is not null then
          perform v4.notify(p_bot_id, 'buyer', 'now', 'gift_sold', 'gift_sold:' || gid::text,
            null, null,
            jsonb_build_object('buyer_id', o.buyer_id, 'order_id', o.id, 'order_no', o.no,
              'code', (select g.code from v4.gift_codes g where g.id = gid),
              'face_minor', it.price_minor, 'currency', o.currency, 'title', it.title));
          n := n + 1;
        end if;
      end if;
      continue;
    end if;
    if it.kind = 'club' then
      -- Продление: с конца текущего срока этого клуба, если он ещё идёт.
      select greatest(now(), coalesce(max(a.ends_at), now())) into st
      from v4.access a
      where a.bot_id = p_bot_id and a.buyer_id = o.buyer_id and a.status = 'active' and a.kind = 'club'
        and v4.club_root(a.product_id) = it.root;
      insert into v4.access (bot_id, buyer_id, product_id, order_id, order_item_id, kind, source, starts_at, ends_at, created_by)
      values (p_bot_id, o.buyer_id, it.product_id, o.id, it.item_id, 'club', 'order', st,
              st + coalesce(it.term, interval '30 days'), p_created_by)
      on conflict (order_item_id) do nothing
      returning id into aid;
      if aid is not null then
        perform v4.enqueue_job('club_invite', 'club_invite:' || aid, p_bot_id,
                               jsonb_build_object('access_id', aid, 'club_id', it.root));
      end if;
    else
      insert into v4.access (bot_id, buyer_id, product_id, order_id, order_item_id, kind, source, created_by)
      values (p_bot_id, o.buyer_id, it.product_id, o.id, it.item_id, 'file', 'order', p_created_by)
      on conflict (order_item_id) do nothing
      returning id into aid;
    end if;
    if aid is not null then
      perform v4.enqueue_job('deliver', 'deliver:' || aid, p_bot_id, jsonb_build_object('access_id', aid));
      n := n + 1;
    end if;
  end loop;
  update v4.orders set status = 'fulfilled' where id = o.id and status = 'open';
  if found then
    insert into v4.order_events (bot_id, order_id, kind, detail, created_by)
    values (p_bot_id, o.id, 'fulfilled', jsonb_build_object('access_granted', n), p_created_by);
  end if;
  return n;
end $$;

-- Возврат, после которого заказ больше не оплачен, обнуляет остаток кода заказа.
-- Уже потраченная часть остаётся в заказах, где её погасили: это дело продавца.
create or replace function v4.void_gift_when_unpaid() returns trigger
language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  o v4.orders;
begin
  if new.kind <> 'refund' then return new; end if;
  select * into o from v4.orders where id = new.order_id and bot_id = new.bot_id;
  if not found then return new; end if;
  if v4.order_paid_minor(o.id, o.currency) >= o.total_minor then return new; end if;
  update v4.gift_codes g set balance_minor = 0
   where g.bot_id = o.bot_id and g.order_id = o.id and g.balance_minor > 0;
  return new;
end $$;

drop trigger if exists order_events_void_gift on v4.order_events;
create trigger order_events_void_gift after insert on v4.order_events
  for each row execute function v4.void_gift_when_unpaid();

-- Сертификаты на продажу (страница сайта «Подарочный сертификат»): активные
-- товары вида gift без вариантов, цена — номинал в базовой валюте магазина.
create or replace function v4.gift_offers(p_bot_id uuid)
returns table (id uuid, title text, price_minor bigint, currency text)
language sql stable as $$
  select p.id, p.title, p.base_price_minor, s.base_currency
  from v4.products p join v4.shops s on s.bot_id = p.bot_id
  where p.bot_id = p_bot_id and p.kind = 'gift' and p.status = 'active'
    and p.parent_id is null and p.base_price_minor > 0
  order by p.base_price_minor, p.id
$$;

revoke all on function v4.void_gift_when_unpaid() from public, anon, authenticated, tenant_bot;
revoke all on function v4.new_gift_code(uuid) from public, anon, authenticated;
grant execute on function v4.new_gift_code(uuid) to service_role, tenant_bot;
revoke all on function v4.gift_offers(uuid) from public, anon, authenticated;
grant execute on function v4.gift_offers(uuid) to service_role, tenant_bot;

select v4.bump_schema(111);

-- Проверка (должно вернуть 111, 1 и 1):
-- select v4.schema_version();
-- select count(*) from pg_trigger where tgname = 'order_events_void_gift';
-- select count(*) from pg_constraint where conname = 'products_gift_plain';
