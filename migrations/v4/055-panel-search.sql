-- Поиск панели v4 (Ctrl+K, план неделя 2 «Ср»): одна строка — заказ по номеру
-- («123» или «#123»), заказы по имени покупателя, товары по названию, покупатели по
-- имени или контакту (телефон, @ник). Без модели. По каждому виду не больше
-- p_limit строк и флаг «есть ещё» — молча ничего не теряем: «ещё» ведёт в раздел.
-- Подстановочные знаки LIKE в запросе экранированы.
create or replace function v4.panel_search(
  p_bot_id uuid, p_q text, p_limit integer default 5
) returns jsonb
language sql stable security invoker set search_path = v4, pg_temp as $$
  with q as (
    select btrim(coalesce(p_q, '')) as raw,
           '%' || replace(replace(replace(btrim(coalesce(p_q, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pat,
           case when btrim(coalesce(p_q, '')) ~ '^#?[0-9]{1,9}$'
                then ltrim(btrim(p_q), '#')::bigint end as no,
           least(greatest(coalesce(p_limit, 5), 1), 20) as lim
  ),
  o as (
    select x.id, x.no, x.currency, x.total_minor, x.created_at, b.name as buyer_name
    from v4.orders x
    left join v4.buyers b on b.bot_id = x.bot_id and b.id = x.buyer_id
    cross join q
    where x.bot_id = p_bot_id and q.raw <> ''
      and (x.no = q.no or (q.no is null and length(q.raw) >= 2 and b.name ilike q.pat))
    order by (x.no = q.no) desc nulls last, x.created_at desc, x.id desc
    limit (select lim + 1 from q)
  ),
  p as (
    select x.id, x.title, x.base_price_minor
    from v4.products x cross join q
    where x.bot_id = p_bot_id and x.parent_id is null and q.raw <> '' and x.title ilike q.pat
    order by x.title, x.id
    limit (select lim + 1 from q)
  ),
  b as (
    select x.id, x.name, x.created_at,
           (select string_agg(c.channel || ':' || c.external_id, ', ' order by c.channel, c.external_id)
              from v4.buyer_channels c where c.bot_id = p_bot_id and c.buyer_id = x.id) as contacts
    from v4.buyers x cross join q
    where x.bot_id = p_bot_id and length(q.raw) >= 2
      and (x.name ilike q.pat or exists (
             select 1 from v4.buyer_channels c
              where c.bot_id = p_bot_id and c.buyer_id = x.id and c.external_id ilike q.pat))
    order by x.created_at desc, x.id desc
    limit (select lim + 1 from q)
  )
  select jsonb_build_object(
    'orders', coalesce((select jsonb_agg(jsonb_build_object(
        'order_id', s.id, 'no', s.no, 'currency', s.currency, 'total_minor', s.total_minor,
        'buyer_name', s.buyer_name)
        order by (s.no = (select no from q)) desc nulls last, s.created_at desc, s.id desc)
      from (select * from o order by (o.no = (select no from q)) desc nulls last, o.created_at desc, o.id desc limit (select lim from q)) s), '[]'::jsonb),
    'orders_more', (select count(*) from o) > (select lim from q),
    'products', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'title', s.title, 'price_minor', s.base_price_minor) order by s.title, s.id)
      from (select * from p order by p.title, p.id limit (select lim from q)) s), '[]'::jsonb),
    'products_more', (select count(*) from p) > (select lim from q),
    'buyers', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'contacts', s.contacts) order by s.created_at desc, s.id desc)
      from (select * from b order by b.created_at desc, b.id desc limit (select lim from q)) s), '[]'::jsonb),
    'buyers_more', (select count(*) from b) > (select lim from q)
  )
$$;

revoke all on function v4.panel_search(uuid, text, integer) from public, anon, authenticated;
grant execute on function v4.panel_search(uuid, text, integer) to service_role, tenant_bot;

-- Проверка (должна вернуть 1):
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname = 'panel_search';
