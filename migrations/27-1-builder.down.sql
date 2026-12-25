-- Откат 27-1. ВНИМАНИЕ: удаляет описания, разговоры и таблицы ботов из конструктора.
-- Сначала выключить конструктор у магазинов (settings.builder), иначе их боты замолчат.
DO $$
DECLARE cur text;
BEGIN
  SELECT substr(c, length('pgrst.db_schemas=') + 1) INTO cur
    FROM pg_db_role_setting s
    JOIN pg_roles r ON r.oid = s.setrole AND r.rolname = 'authenticator'
    CROSS JOIN LATERAL unnest(s.setconfig) AS c
   WHERE c LIKE 'pgrst.db_schemas=%' LIMIT 1;
  IF cur IS NOT NULL THEN
    EXECUTE format('ALTER ROLE authenticator SET pgrst.db_schemas = %L',
      array_to_string(array_remove(regexp_split_to_array(cur, '\s*,\s*'), 'builder'), ', '));
  END IF;
END $$;
NOTIFY pgrst, 'reload config';
DROP SCHEMA IF EXISTS builder CASCADE;
NOTIFY pgrst, 'reload schema';
