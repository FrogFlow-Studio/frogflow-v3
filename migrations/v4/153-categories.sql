-- v4/153: категории каталога у магазина v4 (вопрос 9, 13.12). Как в v3: дерево
-- (parent_id), порядок, «показывать»; у товара — список категорий category_ids
-- (покупатель видит товар в каждой). Покупатель листает категории в чате (кнопки в
-- Telegram, номера в Direct), продавец ведёт их на «Каталоге (v4)», файл и таблица
-- (152) создают недостающие по названию. Перенос из v3 — copy_categories_from_public:
-- id те же, public только читается; повтор безопасен. Удаление категории товаров не
-- удаляет: товары и подкатегории поднимаются на уровень выше. Схема только v4.

create table if not exists v4.categories (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null references v4.shops (bot_id),
  name text not null check (btrim(name) <> '' and length(name) <= 80),
  parent_id uuid,
  sort_order integer not null default 0,
  is_visible boolean not null default true,
  created_at timestamptz not null default now(),
  unique (bot_id, id),
  foreign key (bot_id, parent_id) references v4.categories (bot_id, id),
  check (parent_id is null or parent_id <> id)
);
create index if not exists categories_bot_idx on v4.categories (bot_id, parent_id, sort_order, id);

alter table v4.products add column if not exists category_ids uuid[] not null default '{}';

alter table v4.categories enable row level security;
drop policy if exists tenant_isolation on v4.categories;
create policy tenant_isolation on v4.categories for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.categories from public, anon, authenticated, tenant_bot;
grant select on v4.categories to service_role, tenant_bot;

-- Опись каталога для импорта (152) — теперь и с категориями товара.
create or replace function v4.catalog_index(p_bot_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object(
    'currency', (select s.base_currency from v4.shops s where s.bot_id = p_bot_id),
    'products', coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'title', p.title, 'kind', p.kind, 'status', p.status,
      'price_minor', p.base_price_minor, 'description', coalesce(p.description, ''),
      'keywords', array_to_string(p.keywords, ', '), 'physical', p.physical,
      'track_stock', p.track_stock,
      'on_hand', case when p.track_stock then v4.stock_on_hand(p.bot_id, p.id) end,
      'photos', coalesce(array_length(p.photo_paths, 1), 0),
      'category_ids', to_jsonb(p.category_ids)) order by p.id)
      from v4.products p
      where p.bot_id = p_bot_id and p.parent_id is null), '[]'::jsonb))
$$;

-- Категории магазина и их товары (основные, любой статус: панели нужны и скрытые).
create or replace function v4.list_categories(p_bot_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'name', c.name, 'parent_id', c.parent_id, 'sort_order', c.sort_order,
      'is_visible', c.is_visible,
      'product_ids', coalesce((select jsonb_agg(p.id order by p.created_at, p.id) from v4.products p
                    where p.bot_id = c.bot_id and p.parent_id is null
                      and c.id = any (p.category_ids)), '[]'::jsonb))
    order by c.sort_order, c.name, c.id), '[]'::jsonb)
  from v4.categories c where c.bot_id = p_bot_id
$$;

-- Создать (p_id null) или поправить категорию. Родитель — своего магазина и не
-- потомок самой категории (иначе дерево замкнётся).
create or replace function v4.save_category(
  p_bot_id uuid, p_id uuid, p_name text, p_parent_id uuid, p_sort integer, p_visible boolean
) returns uuid language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  cid uuid;
  n text := left(btrim(coalesce(p_name, '')), 80);
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if n = '' then raise exception using errcode = 'P0001', message = 'v4:bad_status'; end if;
  if p_parent_id is not null then
    perform 1 from v4.categories where bot_id = p_bot_id and id = p_parent_id;
    if not found then raise exception using errcode = 'P0001', message = 'v4:not_found'; end if;
    if p_id is not null and exists (
      with recursive up as (
        select id, parent_id from v4.categories where bot_id = p_bot_id and id = p_parent_id
        union all
        select c.id, c.parent_id from v4.categories c join up on c.id = up.parent_id
         where c.bot_id = p_bot_id)
      select 1 from up where id = p_id) then
      raise exception using errcode = 'P0001', message = 'v4:bad_status';
    end if;
  end if;
  if p_id is null then
    insert into v4.categories (bot_id, name, parent_id, sort_order, is_visible)
    values (p_bot_id, n, p_parent_id,
            coalesce(p_sort, (select coalesce(max(sort_order) + 1, 0) from v4.categories
                               where bot_id = p_bot_id and parent_id is not distinct from p_parent_id)),
            coalesce(p_visible, true))
    returning id into cid;
    return cid;
  end if;
  update v4.categories set name = n, parent_id = p_parent_id,
    sort_order = coalesce(p_sort, sort_order), is_visible = coalesce(p_visible, is_visible)
   where bot_id = p_bot_id and id = p_id
  returning id into cid;
  if cid is null then raise exception using errcode = 'P0001', message = 'v4:not_found'; end if;
  return cid;
end $$;

-- Категория по названию без учёта регистра на верхнем уровне; нет — создаётся (импорт 152).
create or replace function v4.ensure_category(p_bot_id uuid, p_name text)
returns uuid language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  cid uuid;
  n text := left(btrim(coalesce(p_name, '')), 80);
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if n = '' then return null; end if;
  -- Два импорта одновременно не создадут две одинаковые.
  perform pg_advisory_xact_lock(hashtext('v4.ensure_category:' || p_bot_id::text));
  select id into cid from v4.categories
   where bot_id = p_bot_id and lower(name) = lower(n)
   order by (parent_id is null) desc, sort_order, id limit 1;
  if cid is not null then return cid; end if;
  return v4.save_category(p_bot_id, null, n, null, null, true);
end $$;

-- Удалить: товары и подкатегории поднимаются к родителю удаляемой.
create or replace function v4.delete_category(p_bot_id uuid, p_id uuid)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  c v4.categories;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  select * into c from v4.categories where bot_id = p_bot_id and id = p_id for update;
  if not found then return false; end if;
  update v4.categories set parent_id = c.parent_id where bot_id = p_bot_id and parent_id = p_id;
  update v4.products
     set category_ids = case
       when c.parent_id is not null and not (c.parent_id = any (array_remove(category_ids, p_id)))
         then array_remove(category_ids, p_id) || c.parent_id
       else array_remove(category_ids, p_id) end
   where bot_id = p_bot_id and p_id = any (category_ids);
  delete from v4.categories where bot_id = p_bot_id and id = p_id;
  return true;
end $$;

-- Категории товара (основного). Чужие и несуществующие id отбрасываются.
create or replace function v4.set_product_categories(p_bot_id uuid, p_product_id uuid, p_ids uuid[])
returns uuid[] language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  ids uuid[];
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  select coalesce(array_agg(c.id order by array_position(p_ids, c.id)), '{}') into ids
    from v4.categories c where c.bot_id = p_bot_id and c.id = any (coalesce(p_ids, '{}'));
  update v4.products set category_ids = ids
   where bot_id = p_bot_id and id = p_product_id and parent_id is null;
  if not found then raise exception using errcode = 'P0001', message = 'v4:product_not_found'; end if;
  return ids;
end $$;

-- Перенос категорий и их связей с товарами из v3. Только чтение public.
create or replace function v4.copy_categories_from_public(p_bot_id uuid)
returns jsonb language plpgsql set search_path = v4, public, pg_temp as $$
declare
  n_cats integer;
  n_links integer;
begin
  perform 1 from v4.shops where bot_id = p_bot_id;
  if not found then raise exception using errcode = 'P0001', message = 'v4:shop_not_found'; end if;
  insert into v4.categories (id, bot_id, name, parent_id, sort_order, is_visible, created_at)
  select c.id, p_bot_id, left(btrim(c.name), 80), null, coalesce(c.sort_order, 0),
         coalesce(c.is_visible, true), c.created_at
    from public.categories c
   where c.bot_id = p_bot_id and btrim(coalesce(c.name, '')) <> ''
  on conflict (id) do update set name = excluded.name, sort_order = excluded.sort_order,
    is_visible = excluded.is_visible
   where v4.categories.bot_id = p_bot_id;
  get diagnostics n_cats = row_count;
  -- Родители вторым шагом: порядок вставки не важен, ссылки только внутри магазина.
  update v4.categories v set parent_id = c.parent_id
    from public.categories c
   where v.bot_id = p_bot_id and v.id = c.id and c.bot_id = p_bot_id
     and c.parent_id is not null and c.parent_id <> c.id
     and exists (select 1 from v4.categories x where x.bot_id = p_bot_id and x.id = c.parent_id);
  update v4.products v
     set category_ids = coalesce((select array_agg(x order by o)
                                    from unnest(p.category_ids) with ordinality u(x, o)
                                   where exists (select 1 from v4.categories k
                                                  where k.bot_id = p_bot_id and k.id = u.x)), '{}')
    from public.products p
   where v.bot_id = p_bot_id and v.id = p.id and p.bot_id = p_bot_id
     and coalesce(cardinality(p.category_ids), 0) > 0;
  get diagnostics n_links = row_count;
  return jsonb_build_object('categories', n_cats, 'products', n_links);
end $$;

-- «Похожие материалы» (145): в v3 — товары тех же категорий; теперь и в v4.
create or replace function v4.queue_similar(p_bot_id uuid, p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  s v4.shops;
  g v4.similar_materials;
  h integer;
  r record;
  picks jsonb;
  body text;
  n integer := 0;
begin
  select * into g from v4.similar_materials where bot_id = p_bot_id;
  if g.bot_id is null or not g.enabled then return 0; end if;
  select * into s from v4.shops where bot_id = p_bot_id;
  if s.bot_id is null then return 0; end if;
  h := extract(hour from (p_now at time zone s.timezone))::integer;
  if h < 10 or h >= 20 then return 0; end if;
  for r in
    with done as (
      select o.id as order_id, o.buyer_id, max(e.created_at) as fulfilled_at
        from v4.orders o
        join v4.order_events e on e.bot_id = o.bot_id and e.order_id = o.id and e.kind = 'fulfilled'
       where o.bot_id = p_bot_id and o.status = 'fulfilled' and not o.is_test
       group by o.id, o.buyer_id
    ),
    due as (
      -- Самый новый выданный заказ покупателя в окне [N + 3; N] дней.
      select distinct on (d.buyer_id) d.order_id, d.buyer_id, d.fulfilled_at
        from done d
       where d.fulfilled_at <= p_now - make_interval(days => g.days)
         and d.fulfilled_at >= p_now - make_interval(days => g.days + 3)
       order by d.buyer_id, d.fulfilled_at desc, d.order_id desc
    )
    select due.*, b.name from due join v4.buyers b on b.bot_id = p_bot_id and b.id = due.buyer_id
     where v4.buyer_block(p_bot_id, due.buyer_id) is null
       -- Заказ новее (ещё не созревший) — напишем по нему, когда придёт срок.
       and not exists (select 1 from done d2 where d2.buyer_id = due.buyer_id
                         and d2.fulfilled_at > due.fulfilled_at)
       and not exists (select 1 from v4.notifications x where x.bot_id = p_bot_id
                         and x.dedupe_key = 'similar:' || due.order_id::text)
     order by due.fulfilled_at, due.order_id
  loop
    exit when n >= 50;
    select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'title', q.title) order by q.pos, q.id), '[]')
      into picks
      from (
        select distinct on (p.id) p.id, p.title, c.pos
          from (
            -- Сначала «С этим берут» продавца, потом товары тех же категорий (153, как v3).
            select l.related_id as pid, l.position as pos
              from v4.order_items oi
              join v4.product_links l on l.bot_id = oi.bot_id
                   and l.product_id = coalesce((select pp.parent_id from v4.products pp
                                                 where pp.bot_id = oi.bot_id and pp.id = oi.product_id), oi.product_id)
             where oi.bot_id = p_bot_id and oi.order_id = r.order_id
            union all
            select sp.id, 1000 + extract(epoch from sp.created_at)::bigint / 60
              from v4.order_items oi
              join v4.products op on op.bot_id = oi.bot_id
                   and op.id = coalesce((select pp.parent_id from v4.products pp
                                          where pp.bot_id = oi.bot_id and pp.id = oi.product_id), oi.product_id)
              join v4.products sp on sp.bot_id = op.bot_id and sp.id <> op.id
                   and sp.category_ids && op.category_ids
             where oi.bot_id = p_bot_id and oi.order_id = r.order_id
          ) c
          join v4.products p on p.bot_id = p_bot_id and p.id = c.pid
         where true
           and p.status = 'active' and p.parent_id is null
           and (not p.track_stock or v4.stock_on_hand(p_bot_id, p.id) > 0)
           and not exists (
             select 1 from v4.order_items bi
               join v4.orders bo on bo.bot_id = bi.bot_id and bo.id = bi.order_id
               join v4.products bp on bp.bot_id = bi.bot_id and bp.id = bi.product_id
              where bo.bot_id = p_bot_id and bo.buyer_id = r.buyer_id
                and bo.status not in ('cancelled', 'expired')
                and (bp.id = p.id or bp.parent_id = p.id))
         order by p.id, c.pos
      ) q;
    -- Ничего не подобралось — не пишем (как в v3).
    continue when jsonb_array_length(picks) = 0;
    picks := (select jsonb_agg(x) from (select x from jsonb_array_elements(picks) x limit 3) t);
    body := btrim(replace(g.text, '{name}', coalesce(nullif(btrim(r.name), ''), '{hello}')));
    if v4.notify(p_bot_id, 'buyer', 'now', 'similar', 'similar:' || r.order_id::text, null, r.order_id,
         jsonb_build_object('buyer_id', r.buyer_id, 'text', body, 'products', picks)) then
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

revoke all on function v4.list_categories(uuid) from public, anon, authenticated;
revoke all on function v4.save_category(uuid, uuid, text, uuid, integer, boolean) from public, anon, authenticated;
revoke all on function v4.ensure_category(uuid, text) from public, anon, authenticated;
revoke all on function v4.delete_category(uuid, uuid) from public, anon, authenticated;
revoke all on function v4.set_product_categories(uuid, uuid, uuid[]) from public, anon, authenticated;
revoke all on function v4.copy_categories_from_public(uuid) from public, anon, authenticated;
grant execute on function v4.list_categories(uuid) to service_role, tenant_bot;
grant execute on function v4.save_category(uuid, uuid, text, uuid, integer, boolean) to service_role, tenant_bot;
grant execute on function v4.ensure_category(uuid, text) to service_role, tenant_bot;
grant execute on function v4.delete_category(uuid, uuid) to service_role, tenant_bot;
grant execute on function v4.set_product_categories(uuid, uuid, uuid[]) to service_role, tenant_bot;
grant execute on function v4.copy_categories_from_public(uuid) to service_role;

select v4.bump_schema(153);

-- Проверка (должно вернуть 153 и 6):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'v4' and p.proname in ('list_categories', 'save_category',
--     'ensure_category', 'delete_category', 'set_product_categories', 'copy_categories_from_public');
