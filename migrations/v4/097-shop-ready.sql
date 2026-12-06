-- Магазин без строки v4.shops (разбор 06.12, 4.9). Флаг served_by = v4 без
-- переноса: первый же покупатель падал на внешнем ключе (buyers → shops), вебхук
-- отвечал 500, покупатель молчал. Теперь shop_checkout говорит ready: есть ли
-- магазин в схеме v4; ход проверяет это первым и отвечает как «v4 не подключена»
-- (503, площадка повторит, оператор видит сбой), до любой записи.

create or replace function v4.shop_checkout(p_bot_id uuid)
returns jsonb
language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object(
    'ready', exists (select 1 from v4.shops s where s.bot_id = p_bot_id),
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

select v4.bump_schema(97);

-- Проверка (должно вернуть 97 и true):
-- select v4.schema_version();
-- select v4.shop_checkout('00000000-0000-0000-0000-000000000000') ? 'ready';
