-- Откат v4/171.
drop function if exists v4.proof_eta(uuid);
drop function if exists v4.set_proof_eta(uuid, boolean, text);
alter table v4.shops drop column if exists proof_checker;
alter table v4.shops drop column if exists proof_eta;

update v4.schema_version set version = 170, updated_at = now() where id and version = 171;
