-- «Пройдено» из кабинета и из чата — одно правило (разбор 06.12, 17.5).
-- Кабинет только узнаёт покупателя по ссылке и зовёт отметку чата.
-- Схема только v4. Файлы 001–083 не меняются.

create or replace function v4.cabinet_complete(
  p_bot_id uuid, p_token_sha256 text, p_lesson_id uuid, p_now timestamptz default now()
) returns text language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  buyer uuid;
begin
  select cl.buyer_id into buyer from v4.cabinet_links cl
  where cl.token_sha256 = lower(p_token_sha256) and cl.bot_id = p_bot_id and cl.expires_at > p_now;
  if buyer is null then return 'no_access'; end if;
  return v4.buyer_complete_lesson(p_bot_id, buyer, p_lesson_id, p_now);
end $$;

-- Проверка (должна вернуть buyer_complete_lesson):
-- select pg_get_functiondef('v4.cabinet_complete(uuid, text, uuid, timestamptz)')
--   like '%buyer_complete_lesson%';
