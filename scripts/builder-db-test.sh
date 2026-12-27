#!/usr/bin/env bash
# Проверка раздела builder на пустой местной базе: миграция, откат, изоляция, гонки.
# Живую базу не трогает: поднимает свой PostgreSQL и PostgREST во временной папке и гасит их.
# Нужны PostgreSQL (PGBIN) и PostgREST (POSTGREST, https://github.com/PostgREST/postgrest/releases).
set -euo pipefail
cd "$(dirname "$0")/.."
PGBIN=${PGBIN:-/usr/lib/postgresql/16/bin}
POSTGREST=${POSTGREST:-postgrest}
PGPORT=${PGPORT:-55432}
APIPORT=${APIPORT:-55433}
SECRET=local-test-secret-local-test-secret-0000
DIR=$(mktemp -d)
as() { if [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$@"; else "$@"; fi; }
[ "$(id -u)" = 0 ] && chown postgres "$DIR"
cleanup() {
  [ -n "${API_PID:-}" ] && kill "$API_PID" 2>/dev/null || true
  as "$PGBIN/pg_ctl" -D "$DIR/db" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$DIR"
}
trap cleanup EXIT

as "$PGBIN/initdb" -D "$DIR/db" -U postgres -A trust -E UTF8 --locale=C.UTF-8 >/dev/null
as "$PGBIN/pg_ctl" -D "$DIR/db" -w -o "-p $PGPORT -c listen_addresses=127.0.0.1 -k $DIR -c fsync=off" \
  -l "$DIR/pg.log" start >/dev/null
export PGOPTIONS="-c client_min_messages=warning"
sql() { psql -h 127.0.0.1 -p "$PGPORT" -U postgres -v ON_ERROR_STOP=1 -q "$@"; }

# Ровно то, что миграция ждёт от общей базы.
sql <<'SQL'
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS; CREATE ROLE tenant_bot NOLOGIN;
CREATE ROLE authenticator LOGIN NOINHERIT;
GRANT anon, authenticated, service_role, tenant_bot TO authenticator;
ALTER ROLE authenticator SET pgrst.db_schemas = 'public, graphql_public, v4';
CREATE TABLE public.bots (id uuid PRIMARY KEY);
INSERT INTO public.bots VALUES ('00000000-0000-4000-8000-00000000000a'), ('00000000-0000-4000-8000-00000000000b');
CREATE TABLE public.app_settings (bot_id uuid NOT NULL, key text NOT NULL, value text, updated_at timestamptz, UNIQUE (bot_id, key));
CREATE FUNCTION public.current_bot_id() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'bot_id', '')::uuid $$;
CREATE SCHEMA graphql_public; CREATE SCHEMA v4;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role, tenant_bot;
GRANT ALL ON public.app_settings TO service_role, tenant_bot;
SQL
schemas() { sql -Atc "select setconfig from pg_db_role_setting s join pg_roles r on r.oid = s.setrole where rolname = 'authenticator'"; }
before=$(schemas)
sql -f migrations/27-1-builder.sql
sql -f migrations/27-1-builder.sql # повторное применение безвредно
echo "Открытые схемы: $(schemas)"
sql -f migrations/27-1-builder.down.sql
[ "$(schemas)" = "$before" ] || { echo "Откат не вернул список схем: $(schemas)"; exit 1; }
sql -f migrations/27-1-builder.sql

cat >"$DIR/rest.conf" <<CONF
db-uri = "postgres://authenticator@127.0.0.1:$PGPORT/postgres"
db-anon-role = "anon"
db-max-rows = 1000
jwt-secret = "$SECRET"
server-host = "127.0.0.1"
server-port = $APIPORT
CONF
"$POSTGREST" "$DIR/rest.conf" >"$DIR/rest.log" 2>&1 &
API_PID=$!
for _ in $(seq 50); do
  curl -s -o /dev/null "http://127.0.0.1:$APIPORT/" && break
  sleep 0.1
done
BUILDER_TEST_API="http://127.0.0.1:$APIPORT" BUILDER_TEST_SECRET="$SECRET" \
  npx vitest run --no-file-parallelism --project unit tests/builder/store-db.test.ts tests/builder/clients-db.test.ts \
  tests/builder/rows-db.test.ts tests/builder/load-db.test.ts "$@"
