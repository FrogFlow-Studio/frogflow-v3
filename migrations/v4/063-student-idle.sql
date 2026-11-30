-- «Ученик пропал 5 дней» (план, неделя 6, идея 30): ученику с открытым доступом к
-- курсу (у товара есть уроки), который не закончил курс и не проходил уроков
-- p_days дней (1..60, по умолчанию 5), — одно мягкое напоминание со следующим
-- уроком, продавцу (куратору) — строка в сводке. «Один раз»: student_nudges с
-- ключом (доступ, последнее занятие) пишется до уведомления; ученик вернулся и
-- снова пропал — новое занятие, новое напоминание. Последнее занятие — последний
-- пройденный урок этого курса, иначе начало доступа. Пробный заказ не напоминается.
-- Instagram/WhatsApp — только в открытом окне ответа (как 054 nudge_offers).
-- За запуск — до 50 на магазин, остальные возьмёт следующий tick. Схема только v4.

create table if not exists v4.student_nudges (
  bot_id uuid not null,
  access_id uuid not null,
  last_activity_at timestamptz not null,
  nudged_at timestamptz not null default now(),
  primary key (access_id, last_activity_at)
);

alter table v4.student_nudges enable row level security;
drop policy if exists tenant_isolation on v4.student_nudges;
create policy tenant_isolation on v4.student_nudges for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.student_nudges from public, anon, authenticated, tenant_bot;
grant select on v4.student_nudges to tenant_bot;
grant select, insert on v4.student_nudges to service_role;

create or replace function v4.nudge_idle_students(
  p_bot_id uuid, p_days integer default 5, p_now timestamptz default now()
) returns integer language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  s record;
  n integer := 0;
  d integer := least(greatest(coalesce(p_days, 5), 1), 60);
begin
  for s in
    select x.* from (
      select a.id as access_id, a.buyer_id, a.product_id, p.title as course,
        coalesce((select max(g.completed_at) from v4.lesson_progress g
                    join v4.lessons l on l.id = g.lesson_id
                   where g.buyer_id = a.buyer_id and l.product_id = a.product_id),
                 a.starts_at) as last_at,
        (select l.title from v4.lessons l
          where l.product_id = a.product_id
            and not exists (select 1 from v4.lesson_progress g
                             where g.buyer_id = a.buyer_id and g.lesson_id = l.id)
          order by l.position limit 1) as next_lesson,
        v4.buyer_address(p_bot_id, a.buyer_id) as addr,
        (select b.name from v4.buyers b where b.bot_id = p_bot_id and b.id = a.buyer_id) as name
      from v4.access a
      join v4.products p on p.bot_id = a.bot_id and p.id = a.product_id
      left join v4.orders o on o.bot_id = a.bot_id and o.id = a.order_id
      where a.bot_id = p_bot_id and a.status = 'active' and a.starts_at <= p_now
        and not coalesce(o.is_test, false)
        and exists (select 1 from v4.lessons l where l.product_id = a.product_id)
    ) x
    where x.next_lesson is not null
      and x.last_at <= p_now - make_interval(days => d)
      and x.addr is not null
      and v4.reply_window_open(p_bot_id, x.addr ->> 'channel', x.addr ->> 'external_id', p_now)
      and not exists (select 1 from v4.student_nudges k
                       where k.access_id = x.access_id and k.last_activity_at = x.last_at)
    order by x.last_at, x.access_id
    limit 50
  loop
    insert into v4.student_nudges (bot_id, access_id, last_activity_at, nudged_at)
    values (p_bot_id, s.access_id, s.last_at, p_now)
    on conflict do nothing;
    continue when not found;
    if v4.notify(p_bot_id, 'buyer', 'now', 'student_idle',
         'student_idle:buyer:' || s.access_id || ':' || extract(epoch from s.last_at)::bigint, null, null,
         jsonb_build_object('buyer_id', s.buyer_id, 'course', s.course, 'lesson', s.next_lesson)) then
      n := n + 1;
    end if;
    perform v4.notify(p_bot_id, 'seller', 'digest', 'student_idle',
         'student_idle:seller:' || s.access_id || ':' || extract(epoch from s.last_at)::bigint, null, null,
         jsonb_build_object('name', coalesce(s.name, ''), 'course', s.course, 'days', d));
  end loop;
  return n;
end $$;

revoke all on function v4.nudge_idle_students(uuid, integer, timestamptz)
  from public, anon, authenticated, tenant_bot;
grant execute on function v4.nudge_idle_students(uuid, integer, timestamptz) to service_role;

-- Проверка (должна вернуть 1 и 1):
-- select (select count(*) from information_schema.tables
--          where table_schema = 'v4' and table_name = 'student_nudges') as t,
--        (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--          where n.nspname = 'v4' and p.proname = 'nudge_idle_students') as fns;
