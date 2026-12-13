-- Откат 125: возвратные продажи. Уведомления остаются; настройка уходит вместе с таблицей.

drop function if exists v4.queue_winback(uuid, timestamptz);
drop function if exists v4.winback_text(text, text, text);
drop function if exists v4.winback_settings(uuid);
drop function if exists v4.set_winback(uuid, boolean, integer, text, integer, text, text);
drop table if exists v4.winback;

update v4.schema_version set version = 124, updated_at = now() where id and version = 125;
