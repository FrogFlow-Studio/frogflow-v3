drop function if exists v4.open_cases();

update v4.schema_version set version = 162, updated_at = now() where id and version = 163;
