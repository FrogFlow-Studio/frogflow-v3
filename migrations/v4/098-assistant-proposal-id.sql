-- v4/098: «Да»/«Нет» помощника — по номеру предложения (разбор 21.8). Раньше
-- кнопки в Telegram не несли номера: старая кнопка из истории подтверждала
-- последнее (другое) предложение. Теперь кнопка несёт id; решение берёт строку
-- только если открыто именно это предложение. Без id — как раньше (слово «Да»).
-- Схема только v4.

drop function if exists v4.assistant_decide(uuid, text, boolean, timestamptz);

create or replace function v4.assistant_decide(
  p_bot_id uuid, p_actor text, p_yes boolean, p_now timestamptz default now(),
  p_id bigint default null
) returns jsonb language sql security invoker set search_path = v4, pg_temp as $$
  with u as (
    update v4.assistant_pending set decided_at = p_now,
      decision = case when p_yes then 'yes' else 'no' end
    where id = (select id from v4.assistant_pending
                where bot_id = p_bot_id and actor = p_actor and decided_at is null
                  and expires_at > p_now
                order by id desc limit 1)
      and (p_id is null or id = p_id)
      and decided_at is null
    returning id, channel, request, action, input, decision)
  select to_jsonb(u) from u
$$;

revoke all on function v4.assistant_decide(uuid, text, boolean, timestamptz, bigint)
  from public, anon, authenticated;
grant execute on function v4.assistant_decide(uuid, text, boolean, timestamptz, bigint)
  to service_role, tenant_bot;

select v4.bump_schema(98);

-- Проверка (должно вернуть 98 и 1):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname = 'assistant_decide';
