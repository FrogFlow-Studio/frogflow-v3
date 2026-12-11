-- Исходящее (ответ продавца, автоматизация) не открывает окно 24 часа
-- (разбор 06.12, 7.3). Строка канала нужна, чтобы запомнить правило, но
-- last_inbound_at не двигается: окно открывает только сообщение покупателя.
-- Схема только v4. Файлы 001–082 не меняются.

create or replace function v4.ensure_buyer_channel(
  p_bot_id uuid, p_channel text, p_external_id text
) returns uuid language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  bid uuid;
begin
  if p_channel not in ('telegram', 'instagram', 'whatsapp', 'web')
     or btrim(coalesce(p_external_id, '')) = '' then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  select c.buyer_id into bid from v4.buyer_channels c
   where c.bot_id = p_bot_id and c.channel = p_channel and c.external_id = p_external_id
   for update;
  if found then return bid; end if;
  insert into v4.buyers (bot_id) values (p_bot_id) returning id into bid;
  insert into v4.buyer_channels (bot_id, channel, external_id, buyer_id)
  values (p_bot_id, p_channel, p_external_id, bid);
  return bid;
end $$;

revoke all on function v4.ensure_buyer_channel(uuid, text, text) from public, anon, authenticated;
grant execute on function v4.ensure_buyer_channel(uuid, text, text) to service_role, tenant_bot;

-- Проверка (должна вернуть true: строка есть, окно не открыто):
-- select last_inbound_at is null from v4.buyer_channels
--  where buyer_id = v4.ensure_buyer_channel('<bot>', 'instagram', '<chat>');
