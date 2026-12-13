-- Откат v4/142: мастер каналов снова не видит очередь v4.
drop function if exists v4.zernio_inbound_since(uuid, timestamptz, bigint);
update v4.schema_version set version = 141, updated_at = now() where id and version = 142;
