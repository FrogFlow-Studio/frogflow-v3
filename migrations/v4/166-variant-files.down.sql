-- Откат v4/166. Файлы вариантов, уже скопированные в v4.product_files, остаются:
-- это файлы магазина, их видит продавец.
drop function if exists v4.carry_variant_files_from_public(uuid);

update v4.schema_version set version = 165, updated_at = now() where id and version = 166;
