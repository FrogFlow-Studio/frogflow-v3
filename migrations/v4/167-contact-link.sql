-- v4/167: ссылка «связаться с продавцом», как v3 admin_contact_link (находка 14.12).
--
-- В v3 у магазина без модуля «Поддержка» кнопка «Связаться» отвечает покупателю
-- ссылкой продавца (@ник, t.me, сайт или телефон). У живых магазинов 14.12 её
-- задали 6 из 11, модуль «Поддержка» не включён ни у одного. В v4 «Позвать
-- человека» открывает продавцу дело, а покупатель не слышал ни что его передали,
-- ни ссылки. Теперь:
--  * v4.shops.contact_link — одна строка до 200 знаков, пусто — нет ссылки;
--  * set_contact_link / contact_link — запись и чтение (панель, помощник, чат);
--    перенос из v3 — через set_contact_link (src/v4/transfer/shop-carry.ts).
-- Схема public не меняется. Файлы 001–166 не меняем.

alter table v4.shops add column if not exists contact_link text
  check (contact_link is null or (length(contact_link) between 1 and 200
                                  and contact_link !~ '[\r\n]' and contact_link = btrim(contact_link)));

-- Пустая строка или null — убрать ссылку. Ответ: false — строка не подходит.
create or replace function v4.set_contact_link(p_bot_id uuid, p_link text)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  v text := nullif(btrim(coalesce(p_link, '')), '');
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if v is not null and (length(v) > 200 or v ~ '[\r\n]') then return false; end if;
  update v4.shops set contact_link = v where bot_id = p_bot_id;
  if not found then raise exception using errcode = 'P0001', message = 'v4:shop_not_found'; end if;
  return true;
end $$;

create or replace function v4.contact_link(p_bot_id uuid)
returns text language sql stable security invoker set search_path = v4, pg_temp as $$
  select contact_link from v4.shops where bot_id = p_bot_id
$$;

revoke all on function v4.set_contact_link(uuid, text), v4.contact_link(uuid)
  from public, anon, authenticated;
grant execute on function v4.set_contact_link(uuid, text), v4.contact_link(uuid)
  to service_role, tenant_bot;

select v4.bump_schema(167);

-- Проверка (должно вернуть 167, 2 и null у любого магазина):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('set_contact_link', 'contact_link');
-- select contact_link from v4.shops limit 1;
