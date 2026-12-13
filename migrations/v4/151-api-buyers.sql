-- v4/151: публичный API магазина v4 — покупатели (вопрос 7, 13.12). Раньше
-- GET /api/v1/customers у магазина v4 отвечал 409. api_buyers — страница
-- покупателей по id (курсор after — id последнего), с каналами, телефоном из
-- последнего заказа, баллами и временем последнего заказа. updated_since —
-- покупатель создан или сделал заказ не раньше этой даты (своего updated_at у
-- покупателя v4 нет). Пробные заказы не считаются. Схема только v4.

create or replace function v4.api_buyers(
  p_bot_id uuid, p_since timestamptz, p_after uuid, p_limit integer
) returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id, 'name', q.name, 'country', q.country, 'language', q.language,
      'channels', q.channels, 'phone', q.phone, 'points', q.points,
      'created_at', q.created_at, 'last_order_at', q.last_order_at) order by q.id), '[]'::jsonb)
  from (
    select b.id, b.name, b.country, b.language, b.created_at,
      coalesce((select jsonb_agg(jsonb_build_object('channel', c.channel, 'id', c.external_id)
                                 order by c.channel, c.external_id)
                  from v4.buyer_channels c where c.bot_id = b.bot_id and c.buyer_id = b.id),
               '[]'::jsonb) as channels,
      (select o.fulfill_phone from v4.orders o
        where o.bot_id = b.bot_id and o.buyer_id = b.id and o.fulfill_phone is not null
        order by o.created_at desc, o.id desc limit 1) as phone,
      greatest(v4.points_balance(b.bot_id, b.id), 0) as points,
      (select max(o.created_at) from v4.orders o
        where o.bot_id = b.bot_id and o.buyer_id = b.id and not o.is_test) as last_order_at
    from v4.buyers b
    where b.bot_id = p_bot_id
      and (p_after is null or b.id > p_after)
      and (p_since is null or b.created_at >= p_since
           or exists (select 1 from v4.orders o where o.bot_id = b.bot_id and o.buyer_id = b.id
                        and not o.is_test and o.created_at >= p_since))
    order by b.id
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
  ) q
$$;

revoke all on function v4.api_buyers(uuid, timestamptz, uuid, integer) from public, anon, authenticated;
grant execute on function v4.api_buyers(uuid, timestamptz, uuid, integer) to service_role, tenant_bot;

select v4.bump_schema(151);

-- Проверка (должно вернуть 151 и 1):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'v4' and p.proname = 'api_buyers';
