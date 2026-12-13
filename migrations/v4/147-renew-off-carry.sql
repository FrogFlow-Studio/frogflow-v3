-- v4/147: перенос отказов от напоминаний о подписке из v3 (вопрос 4, 13.12).
--
-- В v3 «Не напоминать» — список id товаров в bot_users.state.sub_off. Без переноса
-- v4 напомнил бы ещё раз тому, кто уже отказался. carry_renew_off находит
-- перенесённого покупателя по каналу и id и записывает отказ в v4.renew_off;
-- товар должен быть в каталоге v4 (id товаров при переносе сохраняются).
-- Повтор переноса ничего не дублирует. Схема только v4.

create or replace function v4.carry_renew_off(
  p_bot_id uuid, p_channel text, p_external_id text, p_product_id uuid
) returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  b uuid;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  select buyer_id into b from v4.buyer_channels
    where bot_id = p_bot_id and channel = p_channel and external_id = p_external_id;
  if b is null then return false; end if;
  if not exists (select 1 from v4.products where bot_id = p_bot_id and id = p_product_id) then
    return false;
  end if;
  insert into v4.renew_off (bot_id, buyer_id, product_id) values (p_bot_id, b, p_product_id)
    on conflict do nothing;
  return true;
end $$;

revoke all on function v4.carry_renew_off(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function v4.carry_renew_off(uuid, text, text, uuid) to service_role, tenant_bot;

select v4.bump_schema(147);

-- Проверка (должно вернуть 147 и 1):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'v4' and p.proname = 'carry_renew_off';
