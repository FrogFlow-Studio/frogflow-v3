drop function if exists v4.copy_categories_from_public(uuid);
drop function if exists v4.set_product_categories(uuid, uuid, uuid[]);
drop function if exists v4.delete_category(uuid, uuid);
drop function if exists v4.ensure_category(uuid, text);
drop function if exists v4.save_category(uuid, uuid, text, uuid, integer, boolean);
drop function if exists v4.list_categories(uuid);
-- Опись каталога и «похожие» — как до 153 (152 и 145).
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
      'photos', coalesce(array_length(p.photo_paths, 1), 0)) order by p.id)
      from v4.products p
      where p.bot_id = p_bot_id and p.parent_id is null), '[]'::jsonb))
$$;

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
        select distinct on (p.id) p.id, p.title, l.position as pos
          from v4.order_items oi
          join v4.product_links l on l.bot_id = oi.bot_id
               and l.product_id = coalesce((select pp.parent_id from v4.products pp
                                             where pp.bot_id = oi.bot_id and pp.id = oi.product_id), oi.product_id)
          join v4.products p on p.bot_id = l.bot_id and p.id = l.related_id
         where oi.bot_id = p_bot_id and oi.order_id = r.order_id
           and p.status = 'active' and p.parent_id is null
           and (not p.track_stock or v4.stock_on_hand(p_bot_id, p.id) > 0)
           and not exists (
             select 1 from v4.order_items bi
               join v4.orders bo on bo.bot_id = bi.bot_id and bo.id = bi.order_id
               join v4.products bp on bp.bot_id = bi.bot_id and bp.id = bi.product_id
              where bo.bot_id = p_bot_id and bo.buyer_id = r.buyer_id
                and bo.status not in ('cancelled', 'expired')
                and (bp.id = p.id or bp.parent_id = p.id))
         order by p.id, l.position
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

alter table v4.products drop column if exists category_ids;
drop table if exists v4.categories;
update v4.schema_version set version = 152, updated_at = now() where id and version = 153;
