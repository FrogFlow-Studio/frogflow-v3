-- Откат 101: выдача сертификата снова без уведомления покупателю.
drop trigger if exists certificates_to_buyer on v4.certificates;
drop function if exists v4.certificate_to_buyer();

update v4.schema_version set version = 100, updated_at = now() where id and version = 101;
