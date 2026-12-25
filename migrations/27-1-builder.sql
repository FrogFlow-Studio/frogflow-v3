-- 27-1: раздел builder для конструктора «Свой бот» (этап 1, 25.12).
-- Только добавление: таблицы, колонки и данные public не меняются (база общая с v1).
-- Отдельная схема согласована с Яковом 25.12. Применяет Яков своим словом; пока не
-- применена, ничего не ломается: конструктор включается только настройкой магазина builder.
-- Откат: 27-1-builder.down.sql (удаляет и данные ботов из конструктора).
--
-- «Мост»: бот магазина ходит сюда ключом арендатора (tenant_bot), RLS показывает и
-- принимает только строки своего bot_id. Функции выполняются с правами вызывающего.
-- Описание бота (versions) ключ арендатора только читает: публикует service_role.

CREATE SCHEMA IF NOT EXISTS builder;
REVOKE ALL ON SCHEMA builder FROM PUBLIC;
GRANT USAGE ON SCHEMA builder TO tenant_bot, service_role;

-- Опубликованные описания бота. Версии не меняются: откат — это выбор прежней.
CREATE TABLE IF NOT EXISTS builder.versions (
  bot_id     uuid NOT NULL REFERENCES public.bots(id) ON DELETE CASCADE,
  version    integer NOT NULL CHECK (version > 0),
  spec       jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text,
  PRIMARY KEY (bot_id, version)
);

-- Разговоры: где остановился каждый клиент. rev — версия для условной записи.
CREATE TABLE IF NOT EXISTS builder.conversations (
  bot_id     uuid NOT NULL DEFAULT public.current_bot_id()
             REFERENCES public.bots(id) ON DELETE CASCADE,
  chat_id    text NOT NULL,
  lang       text NOT NULL,
  waiting    text,
  mode       text NOT NULL CHECK (mode IN ('bot', 'operator')),
  vars       jsonb NOT NULL DEFAULT '{}'::jsonb,
  rev        integer NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, chat_id)
);

-- Строки таблиц, которые придумал владелец бота: столбцы описаны в versions.spec.
-- ref — поле id строки (номер счёта, оплаты); обрезано, чтобы длинный текст клиента
-- не упирался в предел индекса.
CREATE TABLE IF NOT EXISTS builder.records (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bot_id     uuid NOT NULL DEFAULT public.current_bot_id()
             REFERENCES public.bots(id) ON DELETE CASCADE,
  table_key  text NOT NULL,
  data       jsonb NOT NULL,
  ref        text GENERATED ALWAYS AS (left(data->>'id', 200)) STORED,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_builder_records_table
  ON builder.records (bot_id, table_key, id);
CREATE INDEX IF NOT EXISTS idx_builder_records_ref
  ON builder.records (bot_id, table_key, ref) WHERE ref IS NOT NULL;

-- Ключи «один раз»: слот записи, единица товара, зачтённая оплата.
CREATE TABLE IF NOT EXISTS builder.claims (
  bot_id     uuid NOT NULL DEFAULT public.current_bot_id()
             REFERENCES public.bots(id) ON DELETE CASCADE,
  key        text COLLATE "C" NOT NULL CHECK (length(key) <= 500),
  owner      text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, key)
);

CREATE TABLE IF NOT EXISTS builder.seqs (
  bot_id uuid NOT NULL DEFAULT public.current_bot_id()
         REFERENCES public.bots(id) ON DELETE CASCADE,
  name   text NOT NULL,
  value  bigint NOT NULL,
  PRIMARY KEY (bot_id, name)
);

-- Напоминания и окончания доступа: разбирает крон раз в минуту.
CREATE TABLE IF NOT EXISTS builder.jobs (
  bot_id  uuid NOT NULL DEFAULT public.current_bot_id()
          REFERENCES public.bots(id) ON DELETE CASCADE,
  key     text NOT NULL,
  chat_id text NOT NULL,
  step    text NOT NULL,
  at      timestamptz NOT NULL,
  PRIMARY KEY (bot_id, key)
);
CREATE INDEX IF NOT EXISTS idx_builder_jobs_due ON builder.jobs (bot_id, at, key);

-- Права: сначала снять всё, потом выдать нужное.
REVOKE ALL ON ALL TABLES IN SCHEMA builder FROM PUBLIC, anon, authenticated, tenant_bot;
GRANT ALL ON ALL TABLES IN SCHEMA builder TO service_role;
GRANT SELECT ON builder.versions TO tenant_bot;
GRANT SELECT, INSERT, UPDATE ON builder.conversations TO tenant_bot;
GRANT SELECT, INSERT, UPDATE (data) ON builder.records TO tenant_bot;
GRANT SELECT, INSERT, DELETE ON builder.claims TO tenant_bot;
GRANT SELECT, INSERT, UPDATE (value) ON builder.seqs TO tenant_bot;
GRANT SELECT, INSERT, UPDATE, DELETE ON builder.jobs TO tenant_bot;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['versions','conversations','records','claims','seqs','jobs'] LOOP
    EXECUTE format('ALTER TABLE builder.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_own ON builder.%I', t);
    EXECUTE format(
      'CREATE POLICY tenant_own ON builder.%I FOR ALL TO tenant_bot
         USING (bot_id = public.current_bot_id())
         WITH CHECK (bot_id = public.current_bot_id())', t);
  END LOOP;
END $$;

-- Записать всё, что изменило событие, целиком или никак. false — разговор успел
-- изменить кто-то другой: ничего не записано, вызывающий читает заново.
CREATE OR REPLACE FUNCTION builder.commit_event(
  p_chat text, p_expected integer, p_conv jsonb, p_rows jsonb, p_updates jsonb, p_jobs jsonb
) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  me uuid := public.current_bot_id();
  x  jsonb;
BEGIN
  IF p_expected IS NULL THEN
    INSERT INTO builder.conversations (bot_id, chat_id, lang, waiting, mode, vars, rev)
    VALUES (me, p_chat, p_conv->>'lang', p_conv->>'waiting', p_conv->>'mode',
            p_conv->'vars', (p_conv->>'rev')::integer)
    ON CONFLICT (bot_id, chat_id) DO NOTHING;
  ELSE
    UPDATE builder.conversations
       SET lang = p_conv->>'lang', waiting = p_conv->>'waiting', mode = p_conv->>'mode',
           vars = p_conv->'vars', rev = (p_conv->>'rev')::integer, updated_at = now()
     WHERE bot_id = me AND chat_id = p_chat AND rev = p_expected;
  END IF;
  IF NOT FOUND THEN RETURN false; END IF;

  INSERT INTO builder.records (bot_id, table_key, data)
  SELECT me, r.value->>'table', r.value->'row'
    FROM jsonb_array_elements(p_rows) WITH ORDINALITY AS r(value, n) ORDER BY r.n;

  FOR x IN SELECT value FROM jsonb_array_elements(p_updates) LOOP
    UPDATE builder.records SET data = data || (x->'set')
     WHERE bot_id = me AND table_key = x->>'table'
       AND ref = left(x->>'id', 200) AND data->>'id' = x->>'id';
  END LOOP;

  FOR x IN SELECT value FROM jsonb_array_elements(p_jobs) LOOP
    IF x->>'op' = 'put' THEN
      INSERT INTO builder.jobs (bot_id, key, chat_id, step, at)
      VALUES (me, x->'job'->>'key', x->'job'->>'chatId', x->'job'->>'step',
              (x->'job'->>'at')::timestamptz)
      ON CONFLICT (bot_id, key) DO UPDATE
        SET chat_id = excluded.chat_id, step = excluded.step, at = excluded.at;
    ELSE
      DELETE FROM builder.jobs WHERE bot_id = me AND key = x->>'key';
    END IF;
  END LOOP;
  RETURN true;
END $$;

-- Занять ключ: claimed — занят сейчас, mine — уже наш (повтор события), taken — чужой.
CREATE OR REPLACE FUNCTION builder.claim_key(p_key text, p_owner text) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE holder text;
BEGIN
  LOOP
    INSERT INTO builder.claims (bot_id, key, owner)
    VALUES (public.current_bot_id(), p_key, p_owner) ON CONFLICT (bot_id, key) DO NOTHING;
    IF FOUND THEN RETURN 'claimed'; END IF;
    SELECT c.owner INTO holder FROM builder.claims c
     WHERE c.bot_id = public.current_bot_id() AND c.key = p_key;
    -- Ключ могли освободить между двумя командами: тогда пробуем занять ещё раз.
    IF FOUND THEN RETURN CASE WHEN holder = p_owner THEN 'mine' ELSE 'taken' END; END IF;
  END LOOP;
END $$;

-- Массивом, а не строками: PostgREST молча обрезает ответ на 1000 строках.
CREATE OR REPLACE FUNCTION builder.claimed_keys(p_prefix text) RETURNS text[]
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT coalesce(array_agg(key ORDER BY key), '{}') FROM builder.claims
   WHERE bot_id = public.current_bot_id() AND starts_with(key, p_prefix)
$$;

CREATE OR REPLACE FUNCTION builder.next_seq(p_name text) RETURNS bigint
LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$
  INSERT INTO builder.seqs AS s (bot_id, name, value)
  VALUES (public.current_bot_id(), p_name, 1)
  ON CONFLICT (bot_id, name) DO UPDATE SET value = s.value + 1
  RETURNING value
$$;

-- Новая версия описания. Начальные строки кладутся только в таблицы, которых раньше у
-- бота не было: данные владельца публикация не трогает и удалённое не возвращает.
CREATE OR REPLACE FUNCTION builder.publish(p_bot uuid, p_spec jsonb, p_by text) RETURNS integer
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE v integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('builder.publish:' || p_bot::text, 0));
  SELECT coalesce(max(version), 0) + 1 INTO v FROM builder.versions WHERE bot_id = p_bot;
  INSERT INTO builder.records (bot_id, table_key, data)
  SELECT p_bot, t.key, r.value
    FROM jsonb_each(coalesce(p_spec->'tables', '{}'::jsonb)) AS t
    CROSS JOIN LATERAL jsonb_array_elements(coalesce(t.value->'rows', '[]'::jsonb))
      WITH ORDINALITY AS r(value, n)
   WHERE NOT EXISTS (SELECT 1 FROM builder.versions o
                      WHERE o.bot_id = p_bot AND o.spec->'tables' ? t.key)
   ORDER BY t.key, r.n;
  INSERT INTO builder.versions (bot_id, version, spec, created_by) VALUES (p_bot, v, p_spec, p_by);
  RETURN v;
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA builder FROM PUBLIC, anon, authenticated, tenant_bot;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA builder TO service_role;
GRANT EXECUTE ON FUNCTION
  builder.commit_event(text, integer, jsonb, jsonb, jsonb, jsonb),
  builder.claim_key(text, text),
  builder.claimed_keys(text),
  builder.next_seq(text)
TO tenant_bot;

-- Показать схему нашему API (PostgREST): дописать к уже открытым, ничего не убирая.
DO $$
DECLARE cur text;
BEGIN
  SELECT substr(c, length('pgrst.db_schemas=') + 1) INTO cur
    FROM pg_db_role_setting s
    JOIN pg_roles r ON r.oid = s.setrole AND r.rolname = 'authenticator'
    CROSS JOIN LATERAL unnest(s.setconfig) AS c
   WHERE c LIKE 'pgrst.db_schemas=%' LIMIT 1;
  cur := coalesce(nullif(cur, ''), 'public, graphql_public');
  IF NOT ('builder' = ANY (regexp_split_to_array(cur, '\s*,\s*'))) THEN
    EXECUTE format('ALTER ROLE authenticator SET pgrst.db_schemas = %L', cur || ', builder');
  END IF;
END $$;
NOTIFY pgrst, 'reload config';
NOTIFY pgrst, 'reload schema';
