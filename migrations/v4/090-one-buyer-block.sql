-- Один блок покупателя (разбор 06.12, этап 5). До 090 их было два: поле
-- v4.buyers.blocked_at (017; его ставит перенос для заблокированных в v3 и
-- смотрит ИИ-продавец) и таблица v4.buyer_blocks (073; её ставит панель и смотрит
-- ход магазина). Заблокированный в v3 покупатель после переноса снова видел
-- каталог, а блок из панели не видел ИИ. Теперь панель ставит оба, снятие
-- снимает оба, а buyer_block() видит любой из них. Старые функции блока из 017
-- (без причины) удалены: их звал только мёртвый код. Строки не меняются.

drop function if exists v4.block_buyer(uuid, uuid, text, timestamptz);
drop function if exists v4.unblock_buyer(uuid, uuid);

create or replace function v4.block_buyer(
  p_bot_id uuid, p_buyer_id uuid, p_reason text, p_by text
) returns void language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  insert into v4.buyer_blocks (bot_id, buyer_id, reason, blocked_by)
  values (p_bot_id, p_buyer_id, p_reason, p_by)
  on conflict (bot_id, buyer_id) do update
    set reason = excluded.reason, blocked_by = excluded.blocked_by;
  update v4.buyers set blocked_at = coalesce(blocked_at, now()), blocked_by = p_by
   where bot_id = p_bot_id and id = p_buyer_id;
  insert into v4.team_log (bot_id, action, actor, buyer_id, detail)
  values (p_bot_id, 'block', p_by, p_buyer_id, p_reason);
end $$;

create or replace function v4.unblock_buyer(p_bot_id uuid, p_buyer_id uuid, p_by text)
returns void language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  delete from v4.buyer_blocks where bot_id = p_bot_id and buyer_id = p_buyer_id;
  update v4.buyers set blocked_at = null, blocked_by = null
   where bot_id = p_bot_id and id = p_buyer_id and blocked_at is not null;
  insert into v4.team_log (bot_id, action, actor, buyer_id, detail)
  values (p_bot_id, 'unblock', p_by, p_buyer_id, null);
end $$;

-- Причина блока: из панели — её текст, из переноса или старого блока — кто поставил.
create or replace function v4.buyer_block(p_bot_id uuid, p_buyer_id uuid)
returns text language sql stable security invoker set search_path = v4, pg_temp as $$
  select coalesce(
    (select reason from v4.buyer_blocks where bot_id = p_bot_id and buyer_id = p_buyer_id),
    (select coalesce(nullif(blocked_by, ''), 'blocked') from v4.buyers
      where bot_id = p_bot_id and id = p_buyer_id and blocked_at is not null))
$$;

-- Какие из этих покупателей заблокированы (страница «Покупатели (v4)», кнопка блока).
create or replace function v4.blocked_buyers(p_bot_id uuid, p_buyer_ids uuid[])
returns table (buyer_id uuid, reason text)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select b.id, v4.buyer_block(p_bot_id, b.id)
  from v4.buyers b
  where b.bot_id = p_bot_id and b.id = any(p_buyer_ids)
    and v4.buyer_block(p_bot_id, b.id) is not null
  order by b.id
$$;

revoke all on function v4.blocked_buyers(uuid, uuid[]) from public, anon, authenticated;
grant execute on function v4.blocked_buyers(uuid, uuid[]) to service_role, tenant_bot;

select v4.bump_schema(90);

-- Проверка (должно вернуть 90 и 1):
-- select v4.schema_version();
-- select count(*) from pg_proc where proname = 'block_buyer' and pronamespace = 'v4'::regnamespace;
