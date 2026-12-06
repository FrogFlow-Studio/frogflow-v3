-- Откат 096: функций вариантов из панели нет. Заведённые варианты остаются (решение 2).
drop function if exists v4.set_variant_active(uuid, uuid, boolean);
drop function if exists v4.list_variants(uuid, uuid);
drop function if exists v4.save_variant(uuid, uuid, text, bigint, uuid);

update v4.schema_version set version = 95, updated_at = now() where id and version = 96;
