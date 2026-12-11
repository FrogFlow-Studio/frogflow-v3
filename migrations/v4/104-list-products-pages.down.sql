-- Откат 104: каталог снова одним ответом (как в 093).
drop function if exists v4.list_products(uuid, integer, integer);
create or replace function v4.list_products(p_bot_id uuid)
returns table (
  id uuid, title text, kind text, status text, base_price_minor bigint,
  description text, track_stock boolean, on_hand integer, physical boolean
) language sql stable as $$
  select p.id, p.title, p.kind, p.status, p.base_price_minor, p.description, p.track_stock,
    v4.stock_on_hand(p.bot_id, p.id), p.physical
  from v4.products p
  where p.bot_id = p_bot_id and p.parent_id is null
  order by p.created_at, p.id
$$;

revoke all on function v4.list_products(uuid) from public, anon, authenticated;
grant execute on function v4.list_products(uuid) to service_role, tenant_bot;

update v4.schema_version set version = 103, updated_at = now() where id and version = 104;
