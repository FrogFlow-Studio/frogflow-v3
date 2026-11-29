-- Откат 050: подтверждения помощника.
drop function if exists v4.student_accesses(uuid, uuid);
drop function if exists v4.assistant_decide(uuid, text, boolean, timestamptz);
drop function if exists v4.assistant_propose(uuid, text, text, text, text, jsonb, integer, timestamptz);
drop table if exists v4.assistant_pending;
