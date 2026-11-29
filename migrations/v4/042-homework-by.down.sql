-- откат v4/042: функция как в 035, без колонки submitted_by
create or replace function v4.submit_homework(
  p_bot_id uuid, p_buyer_id uuid, p_lesson_id uuid, p_body text, p_by text
) returns uuid language plpgsql as $$
declare
  prod uuid;
begin
  if coalesce(p_body, '') = '' then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  select product_id into prod from v4.lessons where id = p_lesson_id and bot_id = p_bot_id;
  if prod is null then raise exception using errcode = 'P0001', message = 'v4:product_not_found'; end if;
  if not v4.lesson_reached(p_buyer_id, p_lesson_id) then
    raise exception using errcode = 'P0001', message = 'v4:lesson_locked';
  end if;
  if not exists (
    select 1 from v4.access a
    where a.bot_id = p_bot_id and a.buyer_id = p_buyer_id and a.product_id = prod
      and a.status = 'active' and (a.ends_at is null or a.ends_at > now())
  ) then
    raise exception using errcode = 'P0001', message = 'v4:no_access';
  end if;
  insert into v4.homework (bot_id, buyer_id, lesson_id, body)
  values (p_bot_id, p_buyer_id, p_lesson_id, p_body)
  on conflict (buyer_id, lesson_id) do update set body = excluded.body;
  insert into v4.lesson_progress (bot_id, buyer_id, lesson_id)
  values (p_bot_id, p_buyer_id, p_lesson_id)
  on conflict do nothing;
  return v4.next_lesson(p_lesson_id);
end $$;

alter table v4.homework drop column if exists submitted_by;
