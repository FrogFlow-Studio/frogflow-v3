-- Откат 127: обращения покупателей. Уведомления остаются; обращения и история уходят с таблицами.

drop trigger if exists ticket_on_handoff on v4.cases;
drop function if exists v4.carry_ticket(uuid, bigint, integer, text, text, text, timestamptz);
drop function if exists v4.carry_ticket_seq(uuid, integer);
drop function if exists v4.queue_ticket_overdue(uuid, timestamptz);
drop function if exists v4.ticket_overdue_hours(uuid);
drop function if exists v4.open_ticket_no(uuid, uuid);
drop function if exists v4.ticket_history(uuid, uuid);
drop function if exists v4.tickets_page(uuid, text, integer, integer);
drop function if exists v4.set_ticket_overdue_hours(uuid, integer);
drop function if exists v4.rate_ticket(uuid, uuid, uuid, integer);
drop function if exists v4.update_ticket(uuid, uuid, integer, text, text, text, text, boolean);
drop function if exists v4.ticket_on_handoff();
drop function if exists v4.open_ticket(uuid, uuid, uuid, text, text, text, integer, text, text, timestamptz);
drop table if exists v4.ticket_events;
drop table if exists v4.tickets;
alter table v4.shops drop column if exists ticket_overdue_hours;
alter table v4.shops drop column if exists ticket_seq;

update v4.schema_version set version = 126, updated_at = now() where id and version = 127;
