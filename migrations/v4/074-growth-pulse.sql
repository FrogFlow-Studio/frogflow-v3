-- Вторник 8 декабря: «написал → оплатил» на экране «Рост».
-- Считает всех, кто написал, и тех из них, кто уже оплатил. Без предела строк.
-- Схема только v4. Файлы 001–073 не меняются.

create or replace function v4.growth_pulse(p_bot_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object(
    'wrote', (
      select count(distinct buyer_id)::integer
      from v4.messages
      where bot_id = p_bot_id and direction = 'in' and author = 'buyer'
    ),
    'paid', (
      select count(distinct o.buyer_id)::integer
      from v4.orders o
      join v4.order_money m on m.order_id = o.id and m.bot_id = o.bot_id
      where o.bot_id = p_bot_id
        and m.paid_minor > 0
        and o.buyer_id in (
          select buyer_id from v4.messages
          where bot_id = p_bot_id and direction = 'in' and author = 'buyer'
        )
    )
  );
$$;

revoke all on function v4.growth_pulse(uuid) from public, anon, authenticated;
grant execute on function v4.growth_pulse(uuid) to service_role, tenant_bot;

-- Проверка (должна вернуть wrote и paid):
-- select v4.growth_pulse('00000000-0000-4000-8000-000000000000'::uuid);
