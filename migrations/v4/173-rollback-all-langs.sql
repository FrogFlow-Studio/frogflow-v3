-- v4/173: откат на v3 помнит «Все языки» (находка 14.12, сверка 165 и 159).
--
-- copy_to_public (159) переносит в v3 исполненные заказы v4, но заказ «Все языки ×N»
-- (v4.orders.all_langs, 165) приходил в v3 без отметки delivery_lang_choice = 'all'.
-- Сумма ×N переносилась, а повторная выдача в v3 (src/core/orders/deliver-order.ts)
-- отдала бы файлы только на одном языке. Теперь после copy_to_public откат
-- вызывает v4.copy_all_langs_to_public: заказу v3, перенесённому из заказа v4 с
-- all_langs (связь — v4.rollback_carry), ставится 'all'. Только пустая отметка:
-- выбор, сделанный уже в v3, не трогаем. Повтор — ноль.
-- Схема public не меняется: пишется существующее поле. Файлы 001–172 не меняем.

create or replace function v4.copy_all_langs_to_public(p_bot_id uuid) returns integer
language plpgsql as $$
declare
  n integer;
begin
  with up as (
    update public.orders po set delivery_lang_choice = 'all'
    from v4.rollback_carry rc
    join v4.orders o on o.bot_id = rc.bot_id and o.id::text = rc.ref
    where rc.bot_id = p_bot_id and rc.kind = 'order' and o.all_langs
      and po.bot_id = p_bot_id and po.id::text = rc.public_ref
      and po.delivery_lang_choice is null
    returning 1
  ) select count(*) into n from up;
  return n;
end $$;

revoke all on function v4.copy_all_langs_to_public(uuid) from public, anon, authenticated, tenant_bot;
grant execute on function v4.copy_all_langs_to_public(uuid) to service_role;

select v4.bump_schema(173);

-- Проверка (должно вернуть 173 и 1):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname = 'copy_all_langs_to_public';
