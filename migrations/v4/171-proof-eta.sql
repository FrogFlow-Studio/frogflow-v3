-- v4/171: «Чек получен — кто проверит», как v3 delivery.proof_eta (находка 14.12).
--
-- В v3 магазин может включить вместо «ожидайте подтверждения» текст: кто
-- проверяет чек (имя вписывает продавец, delivery.proof_checker; пусто —
-- «Продавец») и что ответ придёт сюда же (src/core/orders/proof-eta.ts). У живых
-- магазинов 14.12 он включён у 1 из 11, без имени и без рабочих часов. В v4
-- покупатель видел общее «Чек у продавца на проверке». Теперь:
--  * v4.shops.proof_eta — включён ли текст (по умолчанию нет);
--  * v4.shops.proof_checker — кто проверяет, до 40 знаков, без < > &;
--  * set_proof_eta / proof_eta — запись и чтение (панель, помощник, карточка
--    заказа); перенос из v3 — через set_proof_eta (src/v4/transfer/shop-carry.ts).
-- Час «проверит до 19:00» не переносим: рабочие часы v4 (003) продавец пока не
-- задаёт, а у живого магазина их нет и в v3. Схема public не меняется.
-- Файлы 001–170 не меняем.

alter table v4.shops add column if not exists proof_eta boolean not null default false;
alter table v4.shops add column if not exists proof_checker text
  check (proof_checker is null or (length(proof_checker) between 1 and 40
                                   and proof_checker = btrim(proof_checker)
                                   and proof_checker !~ '[<>&]'));

-- Пустое имя или null — «Продавец». Ответ: false — имя не годится (длинное, разметка).
create or replace function v4.set_proof_eta(p_bot_id uuid, p_on boolean, p_checker text)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  v text := nullif(btrim(regexp_replace(coalesce(p_checker, ''), '\s+', ' ', 'g')), '');
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if v is not null and (length(v) > 40 or v ~ '[<>&]') then return false; end if;
  update v4.shops set proof_eta = coalesce(p_on, false), proof_checker = v where bot_id = p_bot_id;
  if not found then raise exception using errcode = 'P0001', message = 'v4:shop_not_found'; end if;
  return true;
end $$;

create or replace function v4.proof_eta(p_bot_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select coalesce(
    (select jsonb_build_object('on', proof_eta, 'checker', proof_checker)
     from v4.shops where bot_id = p_bot_id),
    jsonb_build_object('on', false, 'checker', null))
$$;

revoke all on function v4.set_proof_eta(uuid, boolean, text), v4.proof_eta(uuid)
  from public, anon, authenticated;
grant execute on function v4.set_proof_eta(uuid, boolean, text), v4.proof_eta(uuid)
  to service_role, tenant_bot;

select v4.bump_schema(171);

-- Проверка (должно вернуть 171, 2 и {"on": false, "checker": null} у любого магазина):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('set_proof_eta', 'proof_eta');
-- select v4.proof_eta(bot_id) from v4.shops limit 1;
