drop function if exists v4.import_product(uuid, uuid, text, bigint, text, text[], boolean, boolean, integer, text, text);
drop function if exists v4.catalog_index(uuid);
update v4.schema_version set version = 151, updated_at = now() where id and version = 152;
