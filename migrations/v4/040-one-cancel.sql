-- v4/040: одна отмена покупателем. В 039 по ошибке появилась вторая
-- v4.cancel_by_buyer(uuid, uuid, text) рядом с уже существующей (019/027,
-- с проверкой, что заказ этого покупателя). Карточка зовёт существующую,
-- вторую убираем. Схема только v4. Файлы 001–039 не меняем.

drop function if exists v4.cancel_by_buyer(uuid, uuid, text);

-- Проверка (должна вернуть 1 — только cancel_by_buyer(uuid, uuid, bigint)):
-- select count(*) from pg_proc p
--   join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname = 'cancel_by_buyer';
