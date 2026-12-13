-- 155: письмо покупателю сайта v4 через 3 часа без оплаты (пара крона v3
-- fulfillment-reminder:webReminders, web-remind.ts), имя и почта покупателя сайта
-- в v4.buyers и очистка корзин с сайта (cart_handoffs, 154) в prune_queues.
--
-- Схема public не меняется: всё в схеме v4.

-- 1. Имя и почта, введённые при оформлении на сайте. Имя — только если его ещё нет
-- (имя из Telegram не затирается), почта — последняя введённая (на неё письмо об
-- оплате). Неверная почта не пишется (проверка столбца из 004 не роняет заказ).
create or replace function v4.set_web_contact(
  p_bot_id uuid, p_buyer_id uuid, p_name text, p_email text
) returns boolean language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  nm text := nullif(left(btrim(coalesce(p_name, '')), 120), '');
  em text := nullif(lower(btrim(coalesce(p_email, ''))), '');
begin
  if em is not null and (length(em) > 254 or em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    em := null;
  end if;
  update v4.buyers set name = coalesce(name, nm), email = coalesce(em, email)
   where bot_id = p_bot_id and id = p_buyer_id;
  return found;
end $$;

-- 2. Письма по заказу: одно письмо одного вида на заказ (условная запись до отправки).
create table if not exists v4.order_mails (
  bot_id uuid not null references v4.shops (bot_id),
  order_id uuid not null,
  kind text not null check (kind in ('unpaid')),
  sent_to text not null,
  claimed_at timestamptz not null default now(),
  failed text,
  primary key (order_id, kind),
  foreign key (bot_id, order_id) references v4.orders (bot_id, id)
);
alter table v4.order_mails enable row level security;
drop policy if exists tenant_isolation on v4.order_mails;
create policy tenant_isolation on v4.order_mails for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.order_mails from public, anon, authenticated, tenant_bot;
grant select, insert, update on v4.order_mails to service_role;
grant select, insert on v4.order_mails to tenant_bot;
grant update (failed) on v4.order_mails to tenant_bot;

-- Заказ с сайта ждёт оплаты: открыт, не просрочен, долг есть, чека на проверке нет.
create or replace function v4.web_order_unpaid(p_bot_id uuid, p_order_id uuid, p_now timestamptz)
returns boolean language sql stable security invoker set search_path = v4, pg_temp as $$
  select exists (
    select 1 from v4.orders o
      join v4.order_money m on m.order_id = o.id and m.bot_id = o.bot_id
     where o.bot_id = p_bot_id and o.id = p_order_id and o.created_by = 'web' and not o.is_test
       and o.status = 'open' and o.expires_at > p_now
       and m.money_state in ('unpaid', 'partial') and m.due_minor > 0
       and not exists (select 1 from v4.receipts r
                        where r.order_id = o.id and r.status = 'waiting'))
$$;

-- Кому писать: заказы сайта старше 3 и моложе 20 часов (как v3: позже письмо пришло бы
-- почти вместе с отменой), у покупателя есть почта, письма ещё не было. Порция до
-- p_limit, по (created_at, id); отмеченные выпадают, следующий вызов берёт дальше.
create or replace function v4.web_unpaid_mails(
  p_bot_id uuid, p_now timestamptz default now(), p_limit integer default 50
) returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'no', x.no, 'email', x.email, 'due_minor', x.due_minor,
           'currency', x.currency, 'created_at', x.created_at, 'expires_at', x.expires_at)
           order by x.created_at, x.id), '[]'::jsonb)
    from (
      select o.id, o.no, b.email, m.due_minor, m.currency, o.created_at, o.expires_at
        from v4.orders o
        join v4.buyers b on b.bot_id = o.bot_id and b.id = o.buyer_id
        join v4.order_money m on m.order_id = o.id and m.bot_id = o.bot_id
       where o.bot_id = p_bot_id and o.created_by = 'web' and not o.is_test
         and o.status = 'open' and o.expires_at > p_now
         and o.created_at <= p_now - interval '3 hours'
         and o.created_at > p_now - interval '20 hours'
         and m.money_state in ('unpaid', 'partial') and m.due_minor > 0
         and b.email is not null and b.forgotten_at is null
         and not exists (select 1 from v4.receipts r
                          where r.order_id = o.id and r.status = 'waiting')
         and not exists (select 1 from v4.order_mails w
                          where w.order_id = o.id and w.kind = 'unpaid')
       order by o.created_at, o.id
       limit greatest(1, least(coalesce(p_limit, 50), 200))
    ) x
$$;

-- Отметка до отправки: выигравший пишет одно письмо. Заказ перечитывается в той же
-- записи — оплаченный или с чеком за время прохода письма не получит.
create or replace function v4.claim_order_mail(
  p_bot_id uuid, p_order_id uuid, p_kind text, p_to text, p_now timestamptz default now()
) returns boolean language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  if p_kind <> 'unpaid' or not v4.web_order_unpaid(p_bot_id, p_order_id, p_now) then
    return false;
  end if;
  insert into v4.order_mails (bot_id, order_id, kind, sent_to, claimed_at)
  values (p_bot_id, p_order_id, p_kind, btrim(p_to), p_now)
  on conflict do nothing;
  return found;
end $$;

-- Письмо не ушло: причина остаётся в отметке; повтора нет (отправка могла дойти).
create or replace function v4.order_mail_failed(
  p_bot_id uuid, p_order_id uuid, p_kind text, p_error text
) returns boolean language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  update v4.order_mails set failed = left(coalesce(nullif(btrim(p_error), ''), 'error'), 300)
   where bot_id = p_bot_id and order_id = p_order_id and kind = p_kind;
  return found;
end $$;

-- 3. Корзины с сайта (154) живут сутки: забранные и просроченные старше 14 дней
-- убираются вместе с очередями.
create or replace function v4.prune_queues(
  p_now timestamptz default now(), p_limit integer default 5000
) returns jsonb language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  lim integer := greatest(1, least(coalesce(p_limit, 5000), 50000));
  edge timestamptz := p_now - interval '14 days';
  j integer;
  c integer;
  h integer;
begin
  with d as (
    delete from v4.jobs where id in (
      select id from v4.jobs
       where kind in ('telegram_in', 'zernio_in') and status = 'done'
         and coalesce(done_at, created_at) < edge
       order by id limit lim)
    returning 1)
  select count(*) into j from d;
  with d as (
    delete from v4.inbound_claims where ctid in (
      select ctid from v4.inbound_claims where created_at < edge limit lim)
    returning 1)
  select count(*) into c from d;
  with d as (
    delete from v4.cart_handoffs where token_sha256 in (
      select token_sha256 from v4.cart_handoffs
       where expires_at < edge order by token_sha256 limit lim)
    returning 1)
  select count(*) into h from d;
  return jsonb_build_object('jobs', j, 'claims', c, 'handoffs', h,
                            'done', j < lim and c < lim and h < lim);
end $$;

revoke all on function v4.set_web_contact(uuid, uuid, text, text),
  v4.web_order_unpaid(uuid, uuid, timestamptz),
  v4.web_unpaid_mails(uuid, timestamptz, integer),
  v4.claim_order_mail(uuid, uuid, text, text, timestamptz),
  v4.order_mail_failed(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function v4.set_web_contact(uuid, uuid, text, text),
  v4.web_order_unpaid(uuid, uuid, timestamptz),
  v4.web_unpaid_mails(uuid, timestamptz, integer),
  v4.claim_order_mail(uuid, uuid, text, text, timestamptz),
  v4.order_mail_failed(uuid, uuid, text, text) to service_role, tenant_bot;
revoke all on function v4.prune_queues(timestamptz, integer) from public, anon, authenticated, tenant_bot;
grant execute on function v4.prune_queues(timestamptz, integer) to service_role;

select v4.bump_schema(155);

-- Проверка (должно вернуть 155, 1 и 5):
-- select v4.schema_version();
-- select count(*) from information_schema.tables where table_schema = 'v4' and table_name = 'order_mails';
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('set_web_contact', 'web_order_unpaid',
--    'web_unpaid_mails', 'claim_order_mail', 'order_mail_failed');
