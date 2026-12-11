-- Откат v4/086: без версии схемы (код до 086 её не спрашивает).
drop function if exists v4.schema_version();
drop function if exists v4.bump_schema(int);
drop table if exists v4.schema_version;
