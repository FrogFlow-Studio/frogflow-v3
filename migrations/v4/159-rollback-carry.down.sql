-- Откат 159: перенос в v3 при откате магазина и сверка баллов.
drop function if exists v4.points_sync_from_public(uuid);
drop function if exists v4.copy_to_public(uuid, timestamptz);
drop function if exists v4.v3_buyer_key(uuid, uuid);
drop function if exists v4.v3_user_key(text, text);
drop table if exists v4.rollback_carry;
update v4.schema_version set version = 158, updated_at = now() where id and version = 159;
