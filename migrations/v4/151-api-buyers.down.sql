drop function if exists v4.api_buyers(uuid, timestamptz, uuid, integer);
update v4.schema_version set version = 150, updated_at = now() where id and version = 151;
