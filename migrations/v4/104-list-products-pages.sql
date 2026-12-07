-- v4/104: каталог постранично (разбор 9.3). list_products отдавал весь каталог
-- одним ответом; PostgREST режет ответ на max_rows (1000 у Supabase), и магазин
-- с большим каталогом молча терял товары в поиске и в чате. Теперь страница
-- p_offset/p_limit (не больше 500), код читает страницы до конца.
-- Схема только v4.

drop function if exists v4.list_products(uuid);
create or replace function v4.list_products(
  p_bot_id uuid, p_offset integer default 0, p_limit integer default 500
)
returns table (
  id uuid, title text, kind text, status text, base_price_minor bigint,
  description text, track_stock boolean, on_hand integer, physical boolean
) language sql stable as $$
  select p.id, p.title, p.kind, p.status, p.base_price_minor, p.description, p.track_stock,
    v4.stock_on_hand(p.bot_id, p.id), p.physical
  from v4.products p
  where p.bot_id = p_bot_id and p.parent_id is null
  order by p.created_at, p.id
  offset greatest(coalesce(p_offset, 0), 0)
  limit least(greatest(coalesce(p_limit, 500), 1), 500)
$$;

revoke all on function v4.list_products(uuid, integer, integer) from public, anon, authenticated;
grant execute on function v4.list_products(uuid, integer, integer) to service_role, tenant_bot;

select v4.bump_schema(104);

-- Проверка (должно вернуть 104 и 3):
-- select v4.schema_version();
-- select pronargs from pg_proc where proname = 'list_products' and pronamespace = 'v4'::regnamespace;
