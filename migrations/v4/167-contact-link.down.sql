-- Откат v4/167.
drop function if exists v4.contact_link(uuid);
drop function if exists v4.set_contact_link(uuid, text);
alter table v4.shops drop column if exists contact_link;

update v4.schema_version set version = 166, updated_at = now() where id and version = 167;
