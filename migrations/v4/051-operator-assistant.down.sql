-- Откат 051: память помощника оператора.
drop function if exists v4.operator_assistant_history(text, integer);
drop function if exists v4.operator_assistant_say(text, text, text);
drop table if exists v4.operator_assistant_messages;
