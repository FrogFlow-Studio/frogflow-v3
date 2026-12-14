-- v4/168: приписка продавца к сообщению о выдаче, как v3 delivery_email_note (находка 14.12).
--
-- В v3 продавец дописывает к сообщению «заказ выдан» в Instagram и WhatsApp своё
-- правило: «повторная отправка платная», «подписывайтесь на канал». У живых
-- магазинов 14.12 её задали 2 из 11. В v4 сообщение о выдаче было только
-- платформенным. Теперь:
--  * v4.shops.delivery_note — до 1000 знаков, абзацы можно, пусто — без приписки;
--  * set_delivery_note / delivery_note — запись и чтение (панель, помощник, выдача);
--    перенос из v3 — через set_delivery_note (src/v4/transfer/shop-carry.ts).
-- Как в v3, в Telegram приписка не добавляется. Схема public не меняется.
-- Файлы 001–167 не меняем.

alter table v4.shops add column if not exists delivery_note text
  check (delivery_note is null or (length(delivery_note) between 1 and 1000
                                   and delivery_note = btrim(delivery_note)));

-- Пустая строка или null — убрать приписку. Ответ: false — длиннее 1000 знаков.
create or replace function v4.set_delivery_note(p_bot_id uuid, p_note text)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  v text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if v is not null and length(v) > 1000 then return false; end if;
  update v4.shops set delivery_note = v where bot_id = p_bot_id;
  if not found then raise exception using errcode = 'P0001', message = 'v4:shop_not_found'; end if;
  return true;
end $$;

create or replace function v4.delivery_note(p_bot_id uuid)
returns text language sql stable security invoker set search_path = v4, pg_temp as $$
  select delivery_note from v4.shops where bot_id = p_bot_id
$$;

revoke all on function v4.set_delivery_note(uuid, text), v4.delivery_note(uuid)
  from public, anon, authenticated;
grant execute on function v4.set_delivery_note(uuid, text), v4.delivery_note(uuid)
  to service_role, tenant_bot;

select v4.bump_schema(168);

-- Проверка (должно вернуть 168, 2 и null у любого магазина):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('set_delivery_note', 'delivery_note');
-- select delivery_note from v4.shops limit 1;
