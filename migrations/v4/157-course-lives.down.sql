-- Откат 157: эфиры курса.
drop function if exists v4.carry_lives(uuid, uuid, jsonb);
drop function if exists v4.remind_lives(uuid, timestamptz);
drop function if exists v4.buyer_lives(uuid, uuid, timestamptz);
drop function if exists v4.list_lives(uuid, uuid);
drop function if exists v4.delete_live(uuid, uuid);
drop function if exists v4.save_live(uuid, uuid, uuid, uuid, text, timestamptz, integer, text, text, text);
drop table if exists v4.course_lives;
update v4.schema_version set version = 156, updated_at = now() where id and version = 157;
