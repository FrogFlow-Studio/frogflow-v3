-- Откат v4/173.
drop function if exists v4.copy_all_langs_to_public(uuid);

update v4.schema_version set version = 172, updated_at = now() where id and version = 173;
