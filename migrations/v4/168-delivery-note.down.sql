-- Откат v4/168.
drop function if exists v4.delivery_note(uuid);
drop function if exists v4.set_delivery_note(uuid, text);
alter table v4.shops drop column if exists delivery_note;

update v4.schema_version set version = 167, updated_at = now() where id and version = 168;
