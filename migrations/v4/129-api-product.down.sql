-- Откат 129: чтение товара для правки через API.
drop function if exists v4.api_product(uuid, uuid);

update v4.schema_version set version = 128, updated_at = now() where id and version = 129;
