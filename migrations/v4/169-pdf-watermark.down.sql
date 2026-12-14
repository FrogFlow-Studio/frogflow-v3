-- Откат v4/169.
drop function if exists v4.cabinet_file_stamp(uuid, text, uuid, timestamptz);
drop function if exists v4.pdf_watermark(uuid);
drop function if exists v4.set_pdf_watermark(uuid, boolean);
alter table v4.shops drop column if exists pdf_watermark;

update v4.schema_version set version = 168, updated_at = now() where id and version = 169;
