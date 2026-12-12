-- Откат v4/111: товар-сертификат, код по оплате и гашение при возврате убрать.
-- Сначала товары 'gift' должны быть в архиве или удалены продавцом: проверка
-- вида вернётся к ('file', 'club').

drop trigger if exists order_events_void_gift on v4.order_events;
drop function if exists v4.void_gift_when_unpaid();

create or replace function v4.grant_access_for_order(p_bot_id uuid, p_order_id uuid, p_created_by text)
returns integer language plpgsql as $$
declare
  o v4.orders;
  it record;
  aid uuid;
  st timestamptz;
  n integer := 0;
begin
  select * into o from v4.orders where id = p_order_id and bot_id = p_bot_id;
  if not found then raise exception using errcode = 'P0001', message = 'v4:order_not_found'; end if;
  if o.status <> 'open' then return 0; end if;
  for it in
    select oi.id as item_id, p.id as product_id, p.kind, p.term, v4.club_root(p.id) as root
    from v4.order_items oi join v4.products p on p.id = oi.product_id
    where oi.order_id = o.id order by oi.id
  loop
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

drop function if exists v4.save_product(uuid, text, text, bigint, text, uuid, boolean, boolean);
create or replace function v4.save_product(
  p_bot_id uuid, p_title text, p_kind text, p_price_minor bigint,
  p_description text default null, p_product_id uuid default null,
  p_track_stock boolean default false, p_physical boolean default null
) returns uuid language plpgsql as $$
declare
  pid uuid;
begin
  if p_kind not in ('file', 'club') or coalesce(p_title, '') = '' or p_price_minor is null or p_price_minor < 0 then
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

drop function if exists v4.new_gift_code(uuid);
drop function if exists v4.gift_offers(uuid);
alter table v4.gift_codes drop constraint if exists gift_codes_order;
alter table v4.gift_codes drop column if exists order_item_id, drop column if exists order_id;
alter table v4.products drop constraint if exists products_gift_plain;
alter table v4.products drop constraint if exists products_kind_check;
alter table v4.products add constraint products_kind_check check (kind in ('file', 'club'));

update v4.schema_version set version = 110, updated_at = now() where id and version = 111;
