-- 156: тест к уроку в v4 (как в v3, core/courses/lesson-quiz). До этого у v4 были
-- только попытки (033: quiz_attempts, submit_quiz, пауза и сброс продавцом), а
-- самих вопросов не было: тест нельзя было ни задать, ни пройти, перенос из v3 писал
-- «тест — позже». Теперь у урока вопросы (lessons.quiz), ученик проходит тест в чате
-- бота, сервер оценивает ответы (верные варианты наружу не уходят), попытка
-- пишется один раз по счётчику, лимит попыток и пауза — как в v3. Урок с тестом
-- засчитывает только пройденный тест: «Пройдено» вручную его не закрывает.
--
-- Схема public не меняется: всё в схеме v4.

-- 1. Вопросы урока: {questions: [{text, options[], correct[]}], pass, maxAttempts?, pauseMin?}.
-- Подробная проверка — в коде (quizProblem), здесь только форма и размер.
alter table v4.lessons add column if not exists quiz jsonb
  check (quiz is null or (jsonb_typeof(quiz) = 'object'
         and jsonb_typeof(quiz->'questions') = 'array'
         and jsonb_array_length(quiz->'questions') between 1 and 10
         and char_length(quiz::text) <= 20000));
grant update (quiz) on v4.lessons to service_role, tenant_bot;

-- Тест урока задаёт продавец (панель, помощник). null — убрать тест.
-- Итог: ok, no_lesson, bad_quiz.
create or replace function v4.set_lesson_quiz(
  p_bot_id uuid, p_lesson_id uuid, p_quiz jsonb, p_by text
) returns text language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  if coalesce(length(btrim(p_by)), 0) = 0 then
    raise exception using errcode = 'P0001', message = 'v4:reason_required';
  end if;
  if p_quiz is not null and (jsonb_typeof(p_quiz) <> 'object'
       or jsonb_typeof(p_quiz->'questions') <> 'array'
       or jsonb_array_length(p_quiz->'questions') not between 1 and 10
       or char_length(p_quiz::text) > 20000) then
    return 'bad_quiz';
  end if;
  update v4.lessons set quiz = p_quiz where bot_id = p_bot_id and id = p_lesson_id;
  if not found then return 'no_lesson'; end if;
  return 'ok';
end $$;

-- 2. Состояние теста ученика: попытки после последнего сброса (пауза продавца —
-- не попытка), пройден ли, можно ли сдавать сейчас (gate: ok, paused, limit, pause).
-- Пройденный тест лимитом не закрывается (как v3, quizGate).
create or replace function v4.lesson_quiz_state(
  p_buyer_id uuid, p_lesson_id uuid, p_quiz jsonb, p_now timestamptz default now()
) returns jsonb language plpgsql stable security invoker set search_path = v4, pg_temp as $$
declare
  cnt integer;
  maxn integer;
  was_passed boolean;
  is_paused boolean;
  last_at timestamptz;
  mx integer := nullif((p_quiz->>'maxAttempts')::numeric::integer, 0);
  pz integer := nullif((p_quiz->>'pauseMin')::numeric::integer, 0);
  gate text := 'ok';
  wait integer;
begin
  if mx is not null and (mx < 1 or mx > 20) then mx := null; end if;
  if pz is not null and (pz < 1 or pz > 1440) then pz := null; end if;
  select count(*) filter (where not q.paused), coalesce(max(q.n), 0),
         coalesce(bool_or(q.passed), false), coalesce(bool_or(q.paused), false),
         max(q.created_at) filter (where not q.paused)
    into cnt, maxn, was_passed, is_paused, last_at
  from v4.quiz_attempts q
  where q.buyer_id = p_buyer_id and q.lesson_id = p_lesson_id;
  if is_paused then
    gate := 'paused';
  elsif not was_passed and mx is not null and cnt >= mx then
    gate := 'limit';
  elsif not was_passed and pz is not null and last_at is not null
        and last_at + make_interval(mins => pz) > p_now then
    gate := 'pause';
    wait := ceil(extract(epoch from (last_at + make_interval(mins => pz) - p_now)) / 60)::integer;
  end if;
  return jsonb_build_object(
    'attempts', cnt, 'max_n', maxn, 'passed', was_passed, 'gate', gate, 'wait_min', wait,
    'attempts_left', case when mx is null then null else greatest(0, mx - cnt) end);
end $$;

-- 3. Тест для ученика: только открытый урок его живого доступа. Вопросы отдаются
-- целиком (с верными ответами) коду сервера: он показывает вопросы без них и
-- оценивает ответы сам. Итог: {state: ok|no_quiz|no_access|closed, quiz, ...}.
create or replace function v4.buyer_lesson_quiz(
  p_bot_id uuid, p_buyer_id uuid, p_lesson_id uuid, p_now timestamptz default now()
) returns jsonb language plpgsql stable security invoker set search_path = v4, pg_temp as $$
declare
  q jsonb;
  bl record;
begin
  select l.quiz into q from v4.lessons l where l.id = p_lesson_id and l.bot_id = p_bot_id;
  select b.* into bl from v4.buyer_lessons(p_bot_id, p_buyer_id, p_now) b
  where b.lesson_id = p_lesson_id;
  if not found then return jsonb_build_object('state', 'no_access'); end if;
  if q is null then return jsonb_build_object('state', 'no_quiz'); end if;
  if not bl.open then return jsonb_build_object('state', 'closed'); end if;
  return jsonb_build_object('state', 'ok', 'quiz', q, 'title', bl.title, 'course', bl.course,
                            'position', bl."position", 'done', bl.done)
         || v4.lesson_quiz_state(p_buyer_id, p_lesson_id, q, p_now);
end $$;

-- 4. Сдать тест. Оценку (сколько верных) считает код по вопросам из lessons.quiz;
-- здесь — порог, лимит, пауза и запись попытки. Попытка пишется один раз: ученик
-- присылает p_expected — сколько попыток он видел, когда начал; двойное нажатие и
-- повтор события получают stale (и уникальный номер попытки держит гонку). Пройден —
-- урок засчитан (lesson_progress), в ответе следующий урок.
-- Итог: {ok:false, reason: no_quiz|no_access|closed|bad_answers|stale|paused|limit|pause}
-- или {ok:true, passed, percent, score, total, pass, attempts_left, next_lesson}.
create or replace function v4.submit_lesson_quiz(
  p_bot_id uuid, p_buyer_id uuid, p_lesson_id uuid, p_score integer, p_total integer,
  p_expected integer, p_by text, p_now timestamptz default now()
) returns jsonb language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  q jsonb;
  bl record;
  st jsonb;
  total integer;
  pass integer;
  pct integer;
  ok boolean;
  nxt uuid;
  mx integer;
begin
  if coalesce(length(btrim(p_by)), 0) = 0 then
    raise exception using errcode = 'P0001', message = 'v4:reason_required';
  end if;
  select l.quiz into q from v4.lessons l where l.id = p_lesson_id and l.bot_id = p_bot_id;
  select b.* into bl from v4.buyer_lessons(p_bot_id, p_buyer_id, p_now) b
  where b.lesson_id = p_lesson_id;
  if not found then return jsonb_build_object('ok', false, 'reason', 'no_access'); end if;
  if q is null then return jsonb_build_object('ok', false, 'reason', 'no_quiz'); end if;
  if not bl.open then return jsonb_build_object('ok', false, 'reason', 'closed'); end if;
  total := jsonb_array_length(q->'questions');
  if p_total is distinct from total or p_score is null or p_score < 0 or p_score > total then
    return jsonb_build_object('ok', false, 'reason', 'bad_answers');
  end if;
  st := v4.lesson_quiz_state(p_buyer_id, p_lesson_id, q, p_now);
  if (st->>'attempts')::integer is distinct from p_expected then
    return jsonb_build_object('ok', false, 'reason', 'stale');
  end if;
  if st->>'gate' <> 'ok' then
    return jsonb_build_object('ok', false, 'reason', st->>'gate', 'wait_min', st->'wait_min');
  end if;
  pass := coalesce(nullif((q->>'pass')::numeric::integer, 0), 70);
  if pass < 1 or pass > 100 then pass := 70; end if;
  pct := round(p_score * 100.0 / total)::integer;
  ok := pct >= pass;
  begin
    insert into v4.quiz_attempts (bot_id, buyer_id, lesson_id, n, passed, paused, created_by, created_at)
    values (p_bot_id, p_buyer_id, p_lesson_id, (st->>'max_n')::integer + 1, ok, false,
            left(p_by, 120), p_now);
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'reason', 'stale');
  end;
  if ok then
    insert into v4.lesson_progress (bot_id, buyer_id, lesson_id, completed_at)
    values (p_bot_id, p_buyer_id, p_lesson_id, p_now)
    on conflict do nothing;
    nxt := v4.next_lesson(p_lesson_id);
  end if;
  mx := nullif((q->>'maxAttempts')::numeric::integer, 0);
  if mx is not null and (mx < 1 or mx > 20) then mx := null; end if;
  return jsonb_build_object(
    'ok', true, 'passed', ok, 'percent', pct, 'score', p_score, 'total', total, 'pass', pass,
    'attempts_left', case when mx is null or ok or (st->>'passed')::boolean then null
                          else greatest(0, mx - (st->>'attempts')::integer - 1) end,
    'next_lesson', nxt);
end $$;

-- 5. «Пройдено» вручную у урока с тестом — нет: его засчитывает тест (как v3,
-- setLessonDone). Итог: ok, already, closed, no_access и quiz. Кабинет зовёт эту
-- же отметку (084), правило одно.
create or replace function v4.buyer_complete_lesson(
  p_bot_id uuid, p_buyer_id uuid, p_lesson_id uuid, p_now timestamptz default now()
) returns text language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  wrote boolean;
begin
  if exists (select 1 from v4.lessons l
             where l.id = p_lesson_id and l.bot_id = p_bot_id and l.quiz is not null)
     and not exists (select 1 from v4.lesson_progress g
                     where g.bot_id = p_bot_id and g.buyer_id = p_buyer_id
                       and g.lesson_id = p_lesson_id) then
    return 'quiz';
  end if;
  begin
    wrote := v4.complete_lesson(p_bot_id, p_buyer_id, p_lesson_id, p_now);
  exception when sqlstate 'P0001' then
    if sqlerrm = 'v4:lesson_closed' then return 'closed'; end if;
    return 'no_access';
  end;
  return case when wrote then 'ok' else 'already' end;
end $$;

-- 6. Уроки ученика (чат), уроки кабинета и уроки панели знают, есть ли у урока тест.
drop function if exists v4.buyer_lessons(uuid, uuid, timestamptz);
create function v4.buyer_lessons(
  p_bot_id uuid, p_buyer_id uuid, p_now timestamptz default now()
) returns table (course text, lesson_id uuid, title text, "position" integer,
                 opens_at timestamptz, open boolean, done boolean, body text, link text,
                 quiz boolean)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select x.course, x.lesson_id, x.title, x."position", x.opens_at, x.opens_at <= p_now, x.done,
    case when x.opens_at <= p_now then x.body end,
    case when x.opens_at <= p_now then x.link end,
    x.quiz
  from (
    select distinct on (l.id)
      p.title as course, a.created_at, a.product_id, l.id as lesson_id, l.title, l."position",
      l.body, l.link, l.quiz is not null as quiz,
      v4.course_start(a.id) + make_interval(days => coalesce(l.open_day, 0)) as opens_at,
      exists (select 1 from v4.lesson_progress g
              where g.bot_id = p_bot_id and g.buyer_id = p_buyer_id and g.lesson_id = l.id) as done
    from v4.access a
    join v4.products p on p.id = a.product_id
    join v4.lessons l on l.bot_id = a.bot_id and l.product_id = a.product_id
    where a.bot_id = p_bot_id and a.buyer_id = p_buyer_id and a.status = 'active'
      and (a.ends_at is null or a.ends_at > p_now)
    order by l.id, a.created_at desc, a.id
  ) x
  order by x.created_at desc, x.product_id, x."position", x.lesson_id
$$;

drop function if exists v4.cabinet_lessons(uuid, text, timestamptz);
create function v4.cabinet_lessons(
  p_bot_id uuid, p_token_sha256 text, p_now timestamptz default now()
) returns table (access_id uuid, lesson_id uuid, title text, "position" integer,
                 opens_at timestamptz, open boolean, done boolean, body text, link text,
                 quiz boolean)
language plpgsql stable security invoker set search_path = v4, pg_temp as $$
declare
  buyer uuid;
begin
  select cl.buyer_id into buyer from v4.cabinet_links cl
  where cl.token_sha256 = lower(p_token_sha256) and cl.bot_id = p_bot_id and cl.expires_at > p_now;
  if buyer is null then return; end if;
  return query
  select x.access_id, x.lesson_id, x.title, x."position", x.opens_at, x.opens_at <= p_now, x.done,
    case when x.opens_at <= p_now then x.body end,
    case when x.opens_at <= p_now then x.link end,
    x.quiz
  from (
    select a.id as access_id, a.created_at, l.id as lesson_id, l.title, l."position", l.body, l.link,
      l.quiz is not null as quiz,
      v4.course_start(a.id) + make_interval(days => coalesce(l.open_day, 0)) as opens_at,
      exists (select 1 from v4.lesson_progress g where g.buyer_id = buyer and g.lesson_id = l.id) as done
    from v4.access a
    join v4.lessons l on l.bot_id = a.bot_id and l.product_id = a.product_id
    where a.bot_id = p_bot_id and a.buyer_id = buyer and a.status = 'active'
      and (a.ends_at is null or a.ends_at > p_now)
  ) x
  order by x.created_at desc, x.access_id, x."position", x.lesson_id;
end $$;

drop function if exists v4.list_lessons(uuid);
create function v4.list_lessons(p_bot_id uuid)
returns table (id uuid, product_id uuid, title text, "position" integer, open_day integer,
               body text, link text, quiz jsonb)
language sql stable as $$
  select id, product_id, title, "position", open_day, body, link, quiz
  from v4.lessons
  where bot_id = p_bot_id
  order by product_id, "position", id
$$;

-- 7. Тесты уроков курса из v3 (перенос, course-carry): урок с ключом v3 — тот же id,
-- что даёт carry_course (117), у товара и его вариантов. Уже заданный тест не
-- затирается. Итог — сколько уроков получили тест.
create or replace function v4.carry_lesson_quizzes(
  p_bot_id uuid, p_product_id uuid, p_quizzes jsonb
) returns integer language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  t uuid;
  e jsonb;
  n integer := 0;
  wrote integer;
begin
  for t in
    select p.id from v4.products p
    where p.bot_id = p_bot_id and (p.id = p_product_id or p.parent_id = p_product_id)
    order by p.id
  loop
    for e in select * from jsonb_array_elements(coalesce(p_quizzes, '[]'::jsonb)) loop
      if jsonb_typeof(e->'quiz') <> 'object' or jsonb_typeof(e->'quiz'->'questions') <> 'array'
         or jsonb_array_length(e->'quiz'->'questions') not between 1 and 10
         or char_length((e->'quiz')::text) > 20000 then
        continue;
      end if;
      update v4.lessons set quiz = e->'quiz'
      where id = md5('v4lesson:' || p_bot_id || ':' || t || ':' || (e->>'key'))::uuid
        and bot_id = p_bot_id and quiz is null;
      get diagnostics wrote = row_count;
      n := n + wrote;
    end loop;
  end loop;
  return n;
end $$;

revoke all on function v4.set_lesson_quiz(uuid, uuid, jsonb, text),
  v4.lesson_quiz_state(uuid, uuid, jsonb, timestamptz),
  v4.buyer_lesson_quiz(uuid, uuid, uuid, timestamptz),
  v4.submit_lesson_quiz(uuid, uuid, uuid, integer, integer, integer, text, timestamptz),
  v4.buyer_lessons(uuid, uuid, timestamptz),
  v4.list_lessons(uuid),
  v4.carry_lesson_quizzes(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function v4.set_lesson_quiz(uuid, uuid, jsonb, text),
  v4.lesson_quiz_state(uuid, uuid, jsonb, timestamptz),
  v4.buyer_lesson_quiz(uuid, uuid, uuid, timestamptz),
  v4.submit_lesson_quiz(uuid, uuid, uuid, integer, integer, integer, text, timestamptz),
  v4.buyer_lessons(uuid, uuid, timestamptz),
  v4.list_lessons(uuid),
  v4.carry_lesson_quizzes(uuid, uuid, jsonb) to service_role, tenant_bot;
revoke all on function v4.cabinet_lessons(uuid, text, timestamptz)
  from public, anon, authenticated, tenant_bot;
grant execute on function v4.cabinet_lessons(uuid, text, timestamptz) to service_role;

select v4.bump_schema(156);

-- Проверка (должно вернуть 156, 1 и 5):
-- select v4.schema_version();
-- select count(*) from information_schema.columns
--  where table_schema = 'v4' and table_name = 'lessons' and column_name = 'quiz';
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('set_lesson_quiz', 'lesson_quiz_state',
--    'buyer_lesson_quiz', 'submit_lesson_quiz', 'carry_lesson_quizzes');
