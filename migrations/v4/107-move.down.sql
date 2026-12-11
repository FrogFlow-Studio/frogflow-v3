-- Откат 107: без операции переноса в базе (функции снова создаются руками, как раньше).
drop function if exists v4.move_report(uuid, timestamptz);
drop function if exists v4.copy_from_public(uuid);

update v4.schema_version set version = 106, updated_at = now() where id and version = 107;
