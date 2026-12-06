-- Откат 097: shop_checkout как в 039, без ready.
create or replace function v4.shop_checkout(p_bot_id uuid)
returns jsonb
language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object(
    'methods', coalesce((
      select jsonb_agg(jsonb_build_object('kind', m.kind, 'country', m.country) order by m.kind, m.country, m.id)
      from v4.payment_methods m
      where m.bot_id = p_bot_id and m.active), '[]'::jsonb),
    'home', (
      select cc.country from v4.shops s
      join v4.country_currency cc on cc.currency = s.base_currency
      where s.bot_id = p_bot_id
      order by cc.country limit 1),
    'physical', exists (
      select 1 from v4.products p
      where p.bot_id = p_bot_id and p.physical and p.status = 'active'))
$$;

update v4.schema_version set version = 96, updated_at = now() where id and version = 97;
