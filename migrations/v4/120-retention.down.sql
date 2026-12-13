drop function if exists v4.prune_queues(timestamptz, integer);

update v4.schema_version set version = 119, updated_at = now() where id and version = 120;
