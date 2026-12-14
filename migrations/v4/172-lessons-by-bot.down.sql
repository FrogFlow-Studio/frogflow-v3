-- Откат v4/172.
drop function if exists v4.add_bot_lesson(uuid, uuid, text, text, uuid, text);
drop function if exists v4.bot_lesson_courses(uuid);
drop function if exists v4.lessons_by_bot(uuid);
drop function if exists v4.set_lessons_by_bot(uuid, boolean);
alter table v4.shops drop column if exists lessons_by_bot;

update v4.schema_version set version = 171, updated_at = now() where id and version = 172;
