-- Откат v4/091: forget_buyer как в 023, enqueue_broadcast как в 024; версия схемы 90.
create or replace function v4.forget_buyer(
  p_bot_id uuid, p_buyer_id uuid, p_by text, p_now timestamptz default now()
) returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  -- Ключи jsonb, где лежат слова покупателя (пересказ передачи, причина, текст).
  pii text[] := array['reason', 'summary', 'text', 'comment', 'note', 'name', 'phone', 'email', 'question'];
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  update v4.buyers set name = null, email = null, forgotten_at = coalesce(forgotten_at, p_now)
  where bot_id = p_bot_id and id = p_buyer_id;
  if not found then return false; end if;
  update v4.messages set text = ''
  where bot_id = p_bot_id and buyer_id = p_buyer_id and text <> '';
  update v4.comments set text = ''
  where bot_id = p_bot_id and buyer_id = p_buyer_id and text <> '';
  delete from v4.buyer_facts where bot_id = p_bot_id and buyer_id = p_buyer_id;
  -- Слова покупателя в делах, их событиях и уведомлениях; суммы и номера остаются.
  update v4.cases set detail = (detail - pii) || jsonb_build_object('forgotten', true)
  where bot_id = p_bot_id and buyer_id = p_buyer_id and detail ?| pii;
  update v4.case_events e set detail = e.detail - pii
  from v4.cases c
  where c.bot_id = p_bot_id and c.buyer_id = p_buyer_id and e.bot_id = c.bot_id and e.case_id = c.id
    and e.detail ?| pii;
  update v4.notifications n set params = n.params - pii
  from v4.cases c
  where c.bot_id = p_bot_id and c.buyer_id = p_buyer_id and n.bot_id = c.bot_id and n.case_id = c.id
    and n.params ?| pii;
  -- Вопрос покупателя в знаниях и кандидатах в экзамен; ответ продавца остаётся.
  update v4.knowledge k set question = '[обезличено]'
  from v4.cases c
  where c.bot_id = p_bot_id and c.buyer_id = p_buyer_id and k.bot_id = c.bot_id and k.case_id = c.id;
  update v4.exam_candidates set question = '[обезличено]', answer = '[обезличено]'
  where bot_id = p_bot_id and buyer_id = p_buyer_id;
  insert into v4.case_events (bot_id, case_id, kind, detail, created_by)
  select p_bot_id, c.id, 'comment', jsonb_build_object('note', 'Покупатель обезличен по просьбе'), p_by
  from v4.cases c where c.bot_id = p_bot_id and c.buyer_id = p_buyer_id and c.status = 'open';
  return true;
end $$;

create or replace function v4.enqueue_broadcast(
  p_bot_id uuid, p_dedupe_key text, p_text text, p_created_by text
) returns boolean language plpgsql as $$
begin
  if coalesce(p_text, '') = '' or coalesce(p_dedupe_key, '') = '' then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  return v4.enqueue_job('broadcast', p_bot_id::text || ':' || p_dedupe_key, p_bot_id,
    jsonb_build_object('text', p_text, 'by', p_created_by));
end $$;
revoke all on function v4.enqueue_broadcast(uuid, text, text, text) from public, anon, authenticated;
grant execute on function v4.enqueue_broadcast(uuid, text, text, text) to service_role, tenant_bot;

update v4.schema_version set version = 90, updated_at = now() where id and version = 91;
