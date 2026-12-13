-- Откат 131: воронка сделок. Заявки уходят вместе с таблицей (не деньги).
drop trigger if exists lead_on_handoff on v4.cases;
drop trigger if exists lead_on_forget on v4.buyers;
drop function if exists v4.carry_lead(uuid, text, text, text, text, text, text, bigint, text, text, text, timestamptz, timestamptz);
drop function if exists v4.pipeline_board(uuid, timestamptz);
drop function if exists v4.order_pipeline_stage(text, text, boolean, text);
drop function if exists v4.move_lead(uuid, uuid, integer, text, text);
drop function if exists v4.save_lead(uuid, uuid, integer, text, text, bigint, text, text, text, text);
drop function if exists v4.lead_on_forget();
drop function if exists v4.lead_on_handoff();
drop function if exists v4.lead_note(text, text);
drop table if exists v4.leads;

update v4.schema_version set version = 130, updated_at = now() where id and version = 131;
