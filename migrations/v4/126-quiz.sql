-- v4/126: квиз-подбор в чате, как в v3 (этап 9.6 плана 12.12, модуль quiz).
--
-- В v3 продавец задаёт до 5 вопросов с вариантами, у варианта — теги; покупатель
-- отвечает кнопками (в Direct — номером), в конце бот показывает до трёх товаров, в
-- названии, ключевых словах или описании которых больше всего тегов ответов. В v4
-- квиза не было. Теперь:
--  * v4.quizzes — квиз магазина (jsonb того же вида, что app_settings.quiz в v3;
--    разбор и проверка — core/quiz/pure, одна логика на обе версии);
--  * set_quiz / quiz_of — панель, помощник, перенос;
--  * quiz_candidates — товары в продаже (без проданных до нуля при учёте склада) с
--    текстом для подбора: название, ключевые слова, переводы названия и описания.
-- Денежные таблицы не меняются. Схема только v4.

create table if not exists v4.quizzes (
  bot_id uuid primary key,
  quiz jsonb not null check (jsonb_typeof(quiz) = 'object' and length(quiz::text) <= 20000),
  updated_at timestamptz not null default now()
);
alter table v4.quizzes enable row level security;
drop policy if exists tenant_isolation on v4.quizzes;
create policy tenant_isolation on v4.quizzes for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.quizzes from public, anon, authenticated, tenant_bot;
grant select on v4.quizzes to service_role, tenant_bot;

create or replace function v4.set_quiz(p_bot_id uuid, p_quiz jsonb)
returns jsonb language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  q jsonb;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if not exists (select 1 from v4.shops where bot_id = p_bot_id) then
    raise exception using errcode = 'P0001', message = 'v4:shop_not_found';
  end if;
  if p_quiz is null or jsonb_typeof(p_quiz) <> 'object' or length(p_quiz::text) > 20000
     or jsonb_typeof(p_quiz -> 'questions') is distinct from 'array'
     or jsonb_array_length(p_quiz -> 'questions') > 5 then
    raise exception using errcode = 'P0001', message = 'v4:quiz_bad';
  end if;
  insert into v4.quizzes (bot_id, quiz) values (p_bot_id, p_quiz)
  on conflict (bot_id) do update set quiz = excluded.quiz, updated_at = now()
  returning quiz into q;
  return q;
end $$;

create or replace function v4.quiz_of(p_bot_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select quiz from v4.quizzes where bot_id = p_bot_id
$$;

create or replace function v4.quiz_candidates(p_bot_id uuid)
returns table (id uuid, title text, hay text)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select p.id, p.title,
    concat_ws(' ', p.title, array_to_string(p.keywords, ' '),
      (select string_agg(concat_ws(' ', t.title, t.description), ' ')
         from v4.product_texts t where t.bot_id = p.bot_id and t.product_id = p.id))
  from v4.products p
  where p.bot_id = p_bot_id and p.status = 'active'
    and (not p.track_stock or v4.stock_on_hand(p_bot_id, p.id) > 0)
  order by p.title, p.id
$$;

revoke all on function v4.set_quiz(uuid, jsonb) from public, anon, authenticated;
revoke all on function v4.quiz_of(uuid) from public, anon, authenticated;
revoke all on function v4.quiz_candidates(uuid) from public, anon, authenticated;
grant execute on function v4.set_quiz(uuid, jsonb) to service_role, tenant_bot;
grant execute on function v4.quiz_of(uuid) to service_role, tenant_bot;
grant execute on function v4.quiz_candidates(uuid) to service_role, tenant_bot;

select v4.bump_schema(126);

-- Проверка (должно вернуть 126 и 1):
-- select v4.schema_version();
-- select count(*) from information_schema.tables where table_schema = 'v4' and table_name = 'quizzes';
