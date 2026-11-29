-- Откат 049: функции и таблицы помощника (журнал и память разговора удаляются).
drop function if exists v4.shop_brief(uuid, timestamptz);
drop function if exists v4.assistant_history(uuid, text, integer);
drop function if exists v4.assistant_say(uuid, text, text, text);
drop function if exists v4.assistant_note(uuid, text, text, text, text, jsonb, text, jsonb, jsonb);
drop table if exists v4.assistant_messages;
drop table if exists v4.assistant_log;
delete from v4.ai_usage where purpose = 'assistant';
alter table v4.ai_usage drop constraint if exists ai_usage_purpose_check;
alter table v4.ai_usage add constraint ai_usage_purpose_check check (purpose in ('seller', 'comment'));
