-- Откат v4/112: «Отправить снова» убрать. Поставленные задачи deliver доработают сами.

drop function if exists v4.retry_delivery(uuid, uuid, text);

update v4.schema_version set version = 111, updated_at = now() where id and version = 112;
