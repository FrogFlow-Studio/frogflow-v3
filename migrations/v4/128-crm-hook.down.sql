-- Откат 128: вебхук событий заказов в CRM. Очередь и журнал уходят с таблицами.

drop trigger if exists crm_on_order_event on v4.order_events;
drop function if exists v4.crm_log(uuid, integer, integer);
drop function if exists v4.crm_ping_log(uuid, uuid, text, integer);
drop function if exists v4.crm_ping_claim(uuid, timestamptz);
drop function if exists v4.crm_retry(uuid, uuid);
drop function if exists v4.crm_result(uuid, uuid, text, integer, timestamptz);
drop function if exists v4.crm_claim(uuid, integer, timestamptz);
drop function if exists v4.set_crm_hook(uuid, text, text, text[]);
drop function if exists v4.crm_hook_of(uuid);
drop function if exists v4.crm_on_order_event();
drop function if exists v4.crm_body(uuid, text, uuid, jsonb);
drop table if exists v4.crm_deliveries;
drop table if exists v4.crm_hooks;

update v4.schema_version set version = 127, updated_at = now() where id and version = 128;
