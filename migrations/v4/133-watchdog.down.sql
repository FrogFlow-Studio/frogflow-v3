-- Откат 133: сторож. Дела bot_silent остаются в истории, политика — тоже (на неё ссылаются дела).
drop function if exists v4.watch_summary(timestamptz);
drop function if exists v4.watch_record(uuid, boolean, timestamptz);
drop function if exists v4.watch_signals(uuid, timestamptz);
drop function if exists v4.watch_due(uuid, timestamptz);
drop table if exists v4.watch_runs;

update v4.schema_version set version = 132, updated_at = now() where id and version = 133;
