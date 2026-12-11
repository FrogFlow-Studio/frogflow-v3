-- Откат v4/084: кабинет снова отмечает урок своим текстом (как 067).
create or replace function v4.cabinet_complete(
  p_bot_id uuid, p_token_sha256 text, p_lesson_id uuid, p_now timestamptz default now()
) returns text language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  buyer uuid;
  wrote boolean;
begin
  select cl.buyer_id into buyer from v4.cabinet_links cl
  where cl.token_sha256 = lower(p_token_sha256) and cl.bot_id = p_bot_id and cl.expires_at > p_now;
  if buyer is null then return 'no_access'; end if;
  begin
    wrote := v4.complete_lesson(p_bot_id, buyer, p_lesson_id, p_now);
  exception when sqlstate 'P0001' then
    if sqlerrm = 'v4:lesson_closed' then return 'closed'; end if;
    return 'no_access';
  end;
  return case when wrote then 'ok' else 'already' end;
end $$;
