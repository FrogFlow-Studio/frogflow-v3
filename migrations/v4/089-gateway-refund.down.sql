-- Откат v4/089: без возврата по уведомлению шлюза, версия схемы 88.
drop function if exists v4.gateway_refund(uuid, uuid, text, text, text);

update v4.schema_version set version = 88, updated_at = now() where id and version = 89;
