-- Откат 145: «Похожие материалы». Поставленные уведомления остаются.
drop function if exists v4.queue_similar(uuid, timestamptz);
drop function if exists v4.similar_materials_settings(uuid);
drop function if exists v4.set_similar_materials(uuid, boolean, integer, text);
drop table if exists v4.similar_materials;
update v4.schema_version set version = 144, updated_at = now() where id and version = 145;
