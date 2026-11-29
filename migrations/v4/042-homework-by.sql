-- v4/042: кто сдал домашку. С экрана продавец сдаёт её за ученика
-- (submitV4Homework), а p_by функция не сохраняла: в учёте выглядело, будто
-- сдал сам ученик (разбор второй недели, раздел 3). Теперь строка помнит,
-- кто сдал: 'buyer' (бот) или 'seller:<имя>' (экран). Схема только v4.

alter table v4.homework add column if not exists submitted_by text not null default 'buyer';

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
  insert into v4.homework (bot_id, buyer_id, lesson_id, body, submitted_by)
  values (p_bot_id, p_buyer_id, p_lesson_id, p_body, coalesce(nullif(p_by, ''), 'buyer'))
  on conflict (buyer_id, lesson_id) do update
    set body = excluded.body, submitted_by = excluded.submitted_by;
  insert into v4.lesson_progress (bot_id, buyer_id, lesson_id)
  values (p_bot_id, p_buyer_id, p_lesson_id)
  on conflict do nothing;
  return v4.next_lesson(p_lesson_id);
end $$;

-- Проверка (должна вернуть submitted_by):
-- select column_name from information_schema.columns
--  where table_schema = 'v4' and table_name = 'homework' and column_name = 'submitted_by';
