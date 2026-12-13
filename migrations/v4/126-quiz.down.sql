-- Откат 126: квиз-подбор. Квиз уходит вместе с таблицей.

drop function if exists v4.quiz_candidates(uuid);
drop function if exists v4.quiz_of(uuid);
drop function if exists v4.set_quiz(uuid, jsonb);
drop table if exists v4.quizzes;

update v4.schema_version set version = 125, updated_at = now() where id and version = 126;
