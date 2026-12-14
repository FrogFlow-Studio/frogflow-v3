drop function if exists v4.club_join_kicked(uuid, uuid, text, text, boolean);
drop function if exists v4.club_join_check(uuid, text, text, text, timestamptz);
update v4.schema_version set version = 169, updated_at = now() where id and version = 170;
