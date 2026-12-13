-- v4/142: мастер подключения Instagram/WhatsApp видит тестовое сообщение магазина v4
-- (этап 5, повторный поиск «точка входа пропускает v4»).
--
-- Шаг «напишите тестовое сообщение» мастера v3 ищет входящее в журнале вебхука
-- public.zernio_logs. Входящие магазина v4 туда не пишутся — они встают задачей
-- zernio_in в v4.jobs, — поэтому продавец v4 застрял бы на этом шаге навсегда.
-- v4.zernio_inbound_since отдаёт продавцу его же события из очереди после момента
-- `p_since`, постранично по id (страница 200, без молчаливой обрезки: читающий
-- идёт дальше, пока страница полная). Только чтение; задачи не меняются.
-- security definer: v4.jobs закрыта для tenant_bot; чужой магазин — отказ.
-- Схема только v4.

create or replace function v4.zernio_inbound_since(
  p_bot_id uuid, p_since timestamptz, p_after_id bigint default 0
) returns table (id bigint, payload jsonb, created_at timestamptz)
language plpgsql stable security definer set search_path = v4, pg_temp as $$
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  return query
    select j.id, j.payload, j.created_at
    from v4.jobs j
    where j.kind = 'zernio_in' and j.bot_id = p_bot_id
      and j.created_at >= p_since and j.id > coalesce(p_after_id, 0)
      and j.payload->>'event' = 'message.received'
    order by j.id
    limit 200;
end $$;
revoke all on function v4.zernio_inbound_since(uuid, timestamptz, bigint)
  from public, anon, authenticated;
grant execute on function v4.zernio_inbound_since(uuid, timestamptz, bigint)
  to service_role, tenant_bot;

select v4.bump_schema(142);

-- Проверка (должно вернуть 142 и 1):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'v4' and p.proname = 'zernio_inbound_since';
