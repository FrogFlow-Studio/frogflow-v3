-- v4/127: обращения покупателей (мини-helpdesk), как в v3 (этап 9.7 плана 12.12,
-- модуль helpdesk).
--
-- В v3 обращение — тикет со сквозным номером, статусом (открыто / ждём покупателя /
-- закрыто), ответственным и историей; передача от ИИ тоже становится обращением;
-- продавцу напоминают о вопросе без ответа дольше N часов; после закрытия покупатель
-- ставит оценку 1–5. В v4 была только передача продавцу (дело handoff, через 4
-- рабочих часа диалог снова ведёт бот — решение 7). Теперь поверх неё:
--  * v4.tickets — обращение: номер по магазину (v4.shops.ticket_seq), покупатель,
--    тема, статус, ответственный, оценка, rev для условной записи;
--  * v4.ticket_events — история (открыто, повтор, статус, ответственный, заметка,
--    оценка, напоминание);
--  * триггер на новое дело handoff: у покупателя нет открытого обращения — новое,
--    есть — строка «повтор» в его истории. Так обращением становится и кнопка
--    «Позвать человека», и передача от ИИ. Возврат диалога боту обращение не
--    закрывает: закрывает продавец;
--  * update_ticket — статус и ответственный с условием на rev; закрытие ставит
--    покупателю просьбу оценить (ticket_rate) один раз на обращение;
--  * rate_ticket — оценка из кнопки, один раз;
--  * queue_ticket_overdue — продавцу одно напоминание на отрезок ожидания: обращение
--    открыто, последнее сообщение — покупателя, без ответа дольше N часов
--    (v4.shops.ticket_overdue_hours: 0 — выключено, 1, 2, 4, 8, 24), не старше 7 дней;
--  * carry_ticket — перенос открытых обращений v3 с их номерами.
-- Денежные таблицы не меняются. Схема только v4.

alter table v4.shops add column if not exists ticket_seq integer not null default 0 check (ticket_seq >= 0);
alter table v4.shops add column if not exists ticket_overdue_hours integer not null default 0
  check (ticket_overdue_hours in (0, 1, 2, 4, 8, 24));

create table if not exists v4.tickets (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null,
  no integer not null check (no > 0),
  buyer_id uuid not null,
  case_id uuid,
  subject text not null default '' check (length(subject) <= 500),
  status text not null default 'open' check (status in ('open', 'waiting', 'closed')),
  assignee text check (assignee is null or length(assignee) between 1 and 80),
  rating smallint check (rating is null or rating between 1 and 5),
  source text not null default 'chat' check (source in ('chat', 'migration')),
  rev integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz,
  unique (bot_id, no),
  unique (bot_id, id),
  foreign key (bot_id, buyer_id) references v4.buyers (bot_id, id),
  check ((status = 'closed') = (closed_at is not null))
);
create unique index if not exists tickets_one_open on v4.tickets (bot_id, buyer_id) where status <> 'closed';
create index if not exists tickets_list on v4.tickets (bot_id, status, created_at desc, id desc);

create table if not exists v4.ticket_events (
  id bigint generated always as identity primary key,
  bot_id uuid not null,
  ticket_id uuid not null,
  kind text not null check (kind in ('opened', 'repeated', 'status', 'assignee', 'note', 'rated', 'overdue')),
  detail jsonb not null default '{}'::jsonb,
  created_by text not null,
  created_at timestamptz not null default now(),
  foreign key (bot_id, ticket_id) references v4.tickets (bot_id, id)
);
create index if not exists ticket_events_ticket on v4.ticket_events (ticket_id, id);

alter table v4.tickets enable row level security;
alter table v4.ticket_events enable row level security;
drop policy if exists tenant_isolation on v4.tickets;
create policy tenant_isolation on v4.tickets for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
drop policy if exists tenant_isolation on v4.ticket_events;
create policy tenant_isolation on v4.ticket_events for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.tickets from public, anon, authenticated, tenant_bot;
revoke all on v4.ticket_events from public, anon, authenticated, tenant_bot;
grant select on v4.tickets to service_role, tenant_bot;
grant select on v4.ticket_events to service_role, tenant_bot;

-- Новое обращение или повтор в открытом. Возвращает (id, no, created).
create or replace function v4.open_ticket(p_bot_id uuid, p_buyer_id uuid, p_case_id uuid,
  p_subject text, p_created_by text, p_source text default 'chat', p_no integer default null,
  p_status text default 'open', p_assignee text default null, p_created_at timestamptz default now())
returns table (ticket_id uuid, ticket_no integer, created boolean)
language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  t v4.tickets;
  n integer;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  select * into t from v4.tickets where bot_id = p_bot_id and buyer_id = p_buyer_id and status <> 'closed';
  if t.id is not null then
    insert into v4.ticket_events (bot_id, ticket_id, kind, detail, created_by)
      values (p_bot_id, t.id, 'repeated', jsonb_build_object('case_id', p_case_id), p_created_by);
    return query select t.id, t.no, false;
    return;
  end if;
  -- Номер: свой (перенос) не меньше счётчика; иначе следующий. Счётчик под блокировкой строки магазина.
  update v4.shops set ticket_seq = greatest(ticket_seq + 1, coalesce(p_no, 0))
    where bot_id = p_bot_id returning ticket_seq into n;
  if n is null then raise exception using errcode = 'P0001', message = 'v4:shop_not_found'; end if;
  insert into v4.tickets (bot_id, no, buyer_id, case_id, subject, status, assignee, source, created_at, updated_at)
    values (p_bot_id, coalesce(p_no, n), p_buyer_id, p_case_id, left(coalesce(btrim(p_subject), ''), 500),
            case when p_status in ('open', 'waiting') then p_status else 'open' end,
            nullif(left(btrim(coalesce(p_assignee, '')), 80), ''), p_source, p_created_at, p_created_at)
    returning * into t;
  insert into v4.ticket_events (bot_id, ticket_id, kind, detail, created_by)
    values (p_bot_id, t.id, 'opened', jsonb_build_object('case_id', p_case_id), p_created_by);
  return query select t.id, t.no, true;
end $$;

create or replace function v4.ticket_on_handoff() returns trigger
language plpgsql security definer set search_path = v4, pg_temp as $$
begin
  if new.kind = 'handoff' and new.buyer_id is not null then
    perform v4.open_ticket(new.bot_id, new.buyer_id, new.id, coalesce(new.detail ->> 'text', ''), new.created_by);
  end if;
  return new;
end $$;
drop trigger if exists ticket_on_handoff on v4.cases;
create trigger ticket_on_handoff after insert on v4.cases
  for each row execute function v4.ticket_on_handoff();

-- Статус и ответственный: условие на rev. Закрытие — один раз просьба оценить.
-- Возвращает новое rev или null (обращение уже изменили — перечитать).
create or replace function v4.update_ticket(p_bot_id uuid, p_ticket_id uuid, p_rev integer,
  p_status text, p_assignee text, p_note text, p_by text, p_ask_rating boolean default true)
returns integer language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  old v4.tickets;
  t v4.tickets;
  a text := nullif(left(btrim(coalesce(p_assignee, '')), 80), '');
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if p_status not in ('open', 'waiting', 'closed') then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  select * into old from v4.tickets where id = p_ticket_id and bot_id = p_bot_id;
  if old.id is null then raise exception using errcode = 'P0001', message = 'v4:ticket_not_found'; end if;
  -- Открыть закрытое снова можно, только если у покупателя нет другого открытого.
  if old.status = 'closed' and p_status <> 'closed' and exists (
       select 1 from v4.tickets x where x.bot_id = p_bot_id and x.buyer_id = old.buyer_id and x.status <> 'closed') then
    raise exception using errcode = 'P0001', message = 'v4:ticket_other_open';
  end if;
  update v4.tickets set status = p_status, assignee = a, rev = rev + 1, updated_at = now(),
    closed_at = case when p_status = 'closed' then coalesce(closed_at, now()) else null end
    where id = p_ticket_id and bot_id = p_bot_id and rev = p_rev
    returning * into t;
  if t.id is null then return null; end if;
  if old.status <> p_status then
    insert into v4.ticket_events (bot_id, ticket_id, kind, detail, created_by)
      values (p_bot_id, t.id, 'status', jsonb_build_object('status', p_status), p_by);
  end if;
  if coalesce(old.assignee, '') <> coalesce(a, '') then
    insert into v4.ticket_events (bot_id, ticket_id, kind, detail, created_by)
      values (p_bot_id, t.id, 'assignee', jsonb_build_object('assignee', a), p_by);
  end if;
  if nullif(btrim(coalesce(p_note, '')), '') is not null then
    insert into v4.ticket_events (bot_id, ticket_id, kind, detail, created_by)
      values (p_bot_id, t.id, 'note', jsonb_build_object('note', left(btrim(p_note), 1000)), p_by);
  end if;
  -- Просьба оценить — один раз на обращение (ключ уведомления), только при закрытии.
  if p_status = 'closed' and old.status <> 'closed' and p_ask_rating and t.rating is null then
    perform v4.notify(p_bot_id, 'buyer', 'now', 'ticket_rate', 'ticket_rate:' || t.id::text, null, null,
      jsonb_build_object('buyer_id', t.buyer_id, 'ticket_id', t.id, 'no', t.no));
  end if;
  return t.rev;
end $$;

-- Оценка покупателя из кнопки: только закрытого своего обращения, один раз. true — записали.
create or replace function v4.rate_ticket(p_bot_id uuid, p_buyer_id uuid, p_ticket_id uuid, p_rating integer)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  t v4.tickets;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then return false; end if;
  update v4.tickets set rating = p_rating, updated_at = now(), rev = rev + 1
    where id = p_ticket_id and bot_id = p_bot_id and buyer_id = p_buyer_id
      and status = 'closed' and rating is null
    returning * into t;
  if t.id is null then return false; end if;
  insert into v4.ticket_events (bot_id, ticket_id, kind, detail, created_by)
    values (p_bot_id, t.id, 'rated', jsonb_build_object('rating', p_rating), 'buyer');
  -- Низкая оценка (1–2, как в v3) — продавцу.
  if p_rating <= 2 then
    perform v4.notify(p_bot_id, 'seller', 'now', 'ticket_low_rating', 'ticket_low:' || t.id::text, null, null,
      jsonb_build_object('no', t.no, 'rating', p_rating));
  end if;
  return true;
end $$;

create or replace function v4.set_ticket_overdue_hours(p_bot_id uuid, p_hours integer)
returns integer language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  h integer;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if p_hours is null or p_hours not in (0, 1, 2, 4, 8, 24) then
    raise exception using errcode = 'P0001', message = 'v4:ticket_overdue_hours';
  end if;
  update v4.shops set ticket_overdue_hours = p_hours where bot_id = p_bot_id returning ticket_overdue_hours into h;
  if h is null then raise exception using errcode = 'P0001', message = 'v4:shop_not_found'; end if;
  return h;
end $$;

-- Обращения для панели: статус (null — все незакрытые), новые сверху, страницей.
create or replace function v4.tickets_page(p_bot_id uuid, p_status text, p_offset integer, p_limit integer)
returns table (id uuid, no integer, buyer_id uuid, buyer_name text, subject text, status text,
               assignee text, rating smallint, rev integer, created_at timestamptz, updated_at timestamptz,
               last_in timestamptz, last_out timestamptz)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select t.id, t.no, t.buyer_id, b.name, t.subject, t.status, t.assignee, t.rating, t.rev,
         t.created_at, t.updated_at,
         (select max(m.created_at) from v4.messages m
           where m.bot_id = t.bot_id and m.buyer_id = t.buyer_id and m.author = 'buyer' and m.created_at >= t.created_at),
         (select max(m.created_at) from v4.messages m
           where m.bot_id = t.bot_id and m.buyer_id = t.buyer_id and m.author = 'seller' and m.created_at >= t.created_at)
    from v4.tickets t
    left join v4.buyers b on b.id = t.buyer_id and b.bot_id = t.bot_id
   where t.bot_id = p_bot_id
     and (case when p_status is null then t.status <> 'closed' else t.status = p_status end)
   order by t.created_at desc, t.id desc
  offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 200)
$$;

create or replace function v4.ticket_history(p_bot_id uuid, p_ticket_id uuid)
returns table (kind text, detail jsonb, created_by text, created_at timestamptz)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select e.kind, e.detail, e.created_by, e.created_at from v4.ticket_events e
   where e.bot_id = p_bot_id and e.ticket_id = p_ticket_id
   order by e.id
   limit 500
$$;

create or replace function v4.open_ticket_no(p_bot_id uuid, p_buyer_id uuid)
returns integer language sql stable security invoker set search_path = v4, pg_temp as $$
  select no from v4.tickets where bot_id = p_bot_id and buyer_id = p_buyer_id and status <> 'closed'
$$;

create or replace function v4.ticket_overdue_hours(p_bot_id uuid)
returns integer language sql stable security invoker set search_path = v4, pg_temp as $$
  select ticket_overdue_hours from v4.shops where bot_id = p_bot_id
$$;

create or replace function v4.queue_ticket_overdue(p_bot_id uuid, p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  hrs integer;
  r record;
  n integer := 0;
begin
  select ticket_overdue_hours into hrs from v4.shops where bot_id = p_bot_id;
  if coalesce(hrs, 0) = 0 then return 0; end if;
  for r in
    select t.id, t.no, last_in.id as msg_id, last_in.created_at as asked_at
      from v4.tickets t
      cross join lateral (
        select m.id, m.created_at, m.author from v4.messages m
         where m.bot_id = p_bot_id and m.buyer_id = t.buyer_id and m.created_at >= t.created_at
           and m.author in ('buyer', 'seller')
         order by m.created_at desc, m.id desc limit 1) last_in
     where t.bot_id = p_bot_id and t.status = 'open' and last_in.author = 'buyer'
       and last_in.created_at <= p_now - make_interval(hours => hrs)
       and last_in.created_at >= p_now - interval '7 days'
     order by last_in.created_at, t.id
     limit 50
  loop
    if v4.notify(p_bot_id, 'seller', 'now', 'ticket_overdue', 'ticket_overdue:' || r.id::text || ':' || r.msg_id::text,
         null, null, jsonb_build_object('no', r.no, 'hours', hrs)) then
      insert into v4.ticket_events (bot_id, ticket_id, kind, detail, created_by)
        values (p_bot_id, r.id, 'overdue', jsonb_build_object('hours', hrs), 'cron');
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

revoke all on function v4.open_ticket(uuid, uuid, uuid, text, text, text, integer, text, text, timestamptz) from public, anon, authenticated;
revoke all on function v4.ticket_on_handoff() from public, anon, authenticated;
revoke all on function v4.update_ticket(uuid, uuid, integer, text, text, text, text, boolean) from public, anon, authenticated;
revoke all on function v4.rate_ticket(uuid, uuid, uuid, integer) from public, anon, authenticated;
revoke all on function v4.set_ticket_overdue_hours(uuid, integer) from public, anon, authenticated;
revoke all on function v4.tickets_page(uuid, text, integer, integer) from public, anon, authenticated;
revoke all on function v4.ticket_history(uuid, uuid) from public, anon, authenticated;
revoke all on function v4.ticket_overdue_hours(uuid) from public, anon, authenticated;
revoke all on function v4.open_ticket_no(uuid, uuid) from public, anon, authenticated;
grant execute on function v4.open_ticket_no(uuid, uuid) to service_role, tenant_bot;
revoke all on function v4.queue_ticket_overdue(uuid, timestamptz) from public, anon, authenticated;
grant execute on function v4.open_ticket(uuid, uuid, uuid, text, text, text, integer, text, text, timestamptz) to service_role, tenant_bot;
grant execute on function v4.update_ticket(uuid, uuid, integer, text, text, text, text, boolean) to service_role, tenant_bot;
grant execute on function v4.rate_ticket(uuid, uuid, uuid, integer) to service_role, tenant_bot;
grant execute on function v4.set_ticket_overdue_hours(uuid, integer) to service_role, tenant_bot;
grant execute on function v4.tickets_page(uuid, text, integer, integer) to service_role, tenant_bot;
grant execute on function v4.ticket_history(uuid, uuid) to service_role, tenant_bot;
grant execute on function v4.ticket_overdue_hours(uuid) to service_role, tenant_bot;
grant execute on function v4.queue_ticket_overdue(uuid, timestamptz) to service_role;

-- Перенос из v3: счётчик номеров не меньше v3 (helpdesk_seq), чтобы номера не повторились.
create or replace function v4.carry_ticket_seq(p_bot_id uuid, p_seq integer)
returns integer language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  n integer;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  update v4.shops set ticket_seq = greatest(ticket_seq, coalesce(p_seq, 0))
    where bot_id = p_bot_id returning ticket_seq into n;
  return n;
end $$;

-- Перенос открытого обращения v3 (Telegram) с его номером. Покупателя нет, у него уже
-- открытое обращение или номер занят — false, ничего не пишем.
create or replace function v4.carry_ticket(p_bot_id uuid, p_telegram_id bigint, p_no integer,
  p_subject text, p_status text, p_assignee text, p_created_at timestamptz)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  b uuid;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if p_no is null or p_no < 1 or p_status not in ('open', 'waiting') then return false; end if;
  select buyer_id into b from v4.buyer_channels
    where bot_id = p_bot_id and channel = 'telegram' and external_id = p_telegram_id::text;
  if b is null then return false; end if;
  if exists (select 1 from v4.tickets where bot_id = p_bot_id and (no = p_no or (buyer_id = b and status <> 'closed'))) then
    return false;
  end if;
  perform v4.open_ticket(p_bot_id, b, null, p_subject, 'migration', 'migration', p_no, p_status,
                         p_assignee, coalesce(p_created_at, now()));
  return true;
end $$;

revoke all on function v4.carry_ticket_seq(uuid, integer) from public, anon, authenticated;
revoke all on function v4.carry_ticket(uuid, bigint, integer, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function v4.carry_ticket_seq(uuid, integer) to service_role, tenant_bot;
grant execute on function v4.carry_ticket(uuid, bigint, integer, text, text, text, timestamptz) to service_role, tenant_bot;

select v4.bump_schema(127);

-- Проверка (должно вернуть 127 и 2):
-- select v4.schema_version();
-- select count(*) from information_schema.tables where table_schema = 'v4' and table_name in ('tickets', 'ticket_events');
