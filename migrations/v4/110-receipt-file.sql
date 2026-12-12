-- v4/110: чек — файл в хранилище, в базе только путь и хеш (разбор 06.12, 14.6, 14.7).
-- Только схема v4, public не трогается.
--
-- Ход магазина давно кладёт чек в бакет payment-proofs и зовёт submit_receipt
-- с путём и sha256. Старый путь с байтами в hex (submit_receipt_file, 035) никто
-- не зовёт: убираем его и столбец body, чтобы вторая полка не вернулась.
-- Продавцу — путь чека его дела: панель по нему открывает файл (ссылка на
-- 10 минут), а не только отпечаток. Строки — по tenant_isolation.

drop function if exists v4.submit_receipt_file(uuid, uuid, text, text, text, text, text);
alter table v4.receipts drop column if exists body;

create or replace function v4.receipt_file(p_bot_id uuid, p_receipt_id uuid)
returns text language sql stable as $$
  select r.storage_path from v4.receipts r
  where r.bot_id = p_bot_id and r.id = p_receipt_id
$$;

revoke all on function v4.receipt_file(uuid, uuid) from public, anon, authenticated;
grant execute on function v4.receipt_file(uuid, uuid) to service_role, tenant_bot;

select v4.bump_schema(110);

-- Проверка (после применения): старого пути нет, новый есть.
--   select count(*) = 0 from pg_proc where proname = 'submit_receipt_file';
--   select count(*) = 0 from information_schema.columns
--    where table_schema = 'v4' and table_name = 'receipts' and column_name = 'body';
--   select count(*) = 1 from pg_proc where proname = 'receipt_file';
