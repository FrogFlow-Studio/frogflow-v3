-- v4/131: воронка сделок (модуль crm_pipeline, этап 9.12 плана 12.12; перенос
-- v3 core/pipeline). Доска по этапам: Новая, В работе, Ждём оплату, Оплачено,
-- Выполнено, Потеряна.
--  * Заказ на доске стоит по своему статусу и деньгам, руками его не двигают:
--    иначе доска обошла бы оплату и выдачу (как в v3).
--  * Заявка (v4.leads) — покупатель без заказа: продавец заводит её сам или она
--    появляется из передачи продавцу (дело handoff). На покупателя одна открытая
--    заявка: повторная передача дописывает суть в заметку и этап не сбивает;
--    после закрытой — новая.
--  * Покупатель заявки оформил заказ позже неё — дальше сделку ведёт заказ,
--    заявка с доски уходит.
--  * Закрытые (Выполнено, Потеряна) видны 30 дней, открытые — всегда.
--  * Правка и смена этапа — с условием на rev; «забыть покупателя» удаляет его
--    заявки (там имя, контакт и пересказ).
-- Денежные таблицы не меняются. Схема только v4.

create table if not exists v4.leads (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null references v4.shops (bot_id),
  buyer_id uuid,
  stage text not null default 'new'
    check (stage in ('new', 'in_progress', 'awaiting_payment', 'paid', 'won', 'lost')),
  name text not null default '' check (length(name) <= 120),
  contact text not null default '' check (length(contact) <= 120),
  source text not null default 'manual'
    check (source in ('manual', 'handoff', 'ig_comment', 'chat', 'migration')),
  amount_minor bigint check (amount_minor is null or amount_minor > 0),
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  note text check (note is null or length(note) <= 1000),
  owner text check (owner is null or length(owner) between 1 and 80),
  rev integer not null default 0,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz,
  unique (bot_id, id),
  foreign key (bot_id, buyer_id) references v4.buyers (bot_id, id),
  check (name <> '' or contact <> '' or buyer_id is not null),
  check ((stage in ('won', 'lost')) = (closed_at is not null))
);
create unique index if not exists leads_one_open on v4.leads (bot_id, buyer_id)
  where buyer_id is not null and stage not in ('won', 'lost');
create index if not exists leads_board on v4.leads (bot_id, closed_at, created_at desc, id desc);

alter table v4.leads enable row level security;
drop policy if exists tenant_isolation on v4.leads;
create policy tenant_isolation on v4.leads for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.leads from public, anon, authenticated, tenant_bot;
grant select on v4.leads to service_role, tenant_bot;

-- Хвост заметки: длинная история — свежий конец (как v3 appendNote).
create or replace function v4.lead_note(p_prev text, p_line text)
returns text language sql immutable as $$
  select case when nullif(btrim(coalesce(p_line, '')), '') is null then p_prev
    else right(case when p_prev is null or p_prev = '' then btrim(p_line)
                    else p_prev || E'\n' || btrim(p_line) end, 1000) end
$$;

-- Передача продавцу (дело handoff) → заявка покупателя.
create or replace function v4.lead_on_handoff() returns trigger
language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  line text := left(btrim(coalesce(new.detail ->> 'summary', new.detail ->> 'text',
                                    new.detail ->> 'reason', '')), 500);
begin
  if new.kind <> 'handoff' or new.buyer_id is null then return new; end if;
  update v4.leads set note = v4.lead_note(note, line), rev = rev + 1, updated_at = now()
   where bot_id = new.bot_id and buyer_id = new.buyer_id and stage not in ('won', 'lost');
  if not found then
    insert into v4.leads (bot_id, buyer_id, name, source, note, created_by)
    select new.bot_id, new.buyer_id, left(coalesce(b.name, ''), 120), 'handoff',
           nullif(line, ''), new.created_by
      from v4.buyers b where b.bot_id = new.bot_id and b.id = new.buyer_id
    on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists lead_on_handoff on v4.cases;
create trigger lead_on_handoff after insert on v4.cases
  for each row execute function v4.lead_on_handoff();

-- «Забыть покупателя» (forget_buyer ставит forgotten_at): его заявки уходят.
create or replace function v4.lead_on_forget() returns trigger
language plpgsql security definer set search_path = v4, pg_temp as $$
begin
  if new.forgotten_at is not null and old.forgotten_at is null then
    delete from v4.leads where bot_id = new.bot_id and buyer_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists lead_on_forget on v4.buyers;
create trigger lead_on_forget after update of forgotten_at on v4.buyers
  for each row execute function v4.lead_on_forget();

-- Завести (p_id null) или поправить заявку. Возвращает {id, rev}; null — заявку уже
-- изменили (перечитать). Без имени и контакта — отказ lead_empty.
create or replace function v4.save_lead(
  p_bot_id uuid, p_id uuid, p_rev integer, p_name text, p_contact text,
  p_amount_minor bigint, p_currency text, p_note text, p_owner text, p_by text
) returns jsonb language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  n text := left(btrim(coalesce(p_name, '')), 120);
  c text := left(btrim(coalesce(p_contact, '')), 120);
  cur text := nullif(upper(btrim(coalesce(p_currency, ''))), '');
  t v4.leads;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if cur is not null and cur !~ '^[A-Z]{3}$' then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  if p_id is null then
    if n = '' and c = '' then raise exception using errcode = 'P0001', message = 'v4:lead_empty'; end if;
    insert into v4.leads (bot_id, name, contact, amount_minor, currency, note, owner, created_by)
    values (p_bot_id, n, c, case when p_amount_minor > 0 then p_amount_minor end, cur,
            nullif(left(btrim(coalesce(p_note, '')), 1000), ''),
            nullif(left(btrim(coalesce(p_owner, '')), 80), ''), p_by)
    returning * into t;
    return jsonb_build_object('id', t.id, 'rev', t.rev);
  end if;
  select * into t from v4.leads where bot_id = p_bot_id and id = p_id;
  if t.id is null then raise exception using errcode = 'P0001', message = 'v4:lead_not_found'; end if;
  if n = '' and c = '' and t.buyer_id is null then
    raise exception using errcode = 'P0001', message = 'v4:lead_empty';
  end if;
  update v4.leads set name = n, contact = c,
         amount_minor = case when p_amount_minor > 0 then p_amount_minor end, currency = cur,
         note = nullif(left(btrim(coalesce(p_note, '')), 1000), ''),
         owner = nullif(left(btrim(coalesce(p_owner, '')), 80), ''),
         rev = rev + 1, updated_at = now()
   where bot_id = p_bot_id and id = p_id and rev = p_rev
  returning * into t;
  if not found then return null; end if;
  return jsonb_build_object('id', t.id, 'rev', t.rev);
end $$;

-- Этап заявки. Новое rev или null (заявку уже изменили). Открыть закрытую заявку
-- покупателя можно, только если у него нет другой открытой.
create or replace function v4.move_lead(
  p_bot_id uuid, p_id uuid, p_rev integer, p_stage text, p_by text
) returns integer language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  t v4.leads;
  closing boolean := p_stage in ('won', 'lost');
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if p_stage not in ('new', 'in_progress', 'awaiting_payment', 'paid', 'won', 'lost') then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  select * into t from v4.leads where bot_id = p_bot_id and id = p_id;
  if t.id is null then raise exception using errcode = 'P0001', message = 'v4:lead_not_found'; end if;
  if t.closed_at is not null and not closing and t.buyer_id is not null and exists (
       select 1 from v4.leads x where x.bot_id = p_bot_id and x.buyer_id = t.buyer_id
          and x.id <> t.id and x.stage not in ('won', 'lost')) then
    raise exception using errcode = 'P0001', message = 'v4:lead_other_open';
  end if;
  update v4.leads set stage = p_stage, rev = rev + 1, updated_at = now(),
         closed_at = case when closing then coalesce(closed_at, now()) else null end
   where bot_id = p_bot_id and id = p_id and rev = p_rev
  returning * into t;
  if not found then return null; end if;
  return t.rev;
end $$;

-- Этап заказа: по статусу, деньгам и шагу выдачи.
create or replace function v4.order_pipeline_stage(p_status text, p_money text, p_physical boolean, p_step text)
returns text language sql immutable as $$
  select case
    when p_status in ('cancelled', 'expired') then 'lost'
    when p_status = 'fulfilled' and (not p_physical or p_step = 'handed') then 'won'
    when p_money in ('paid', 'overpaid') then 'paid'
    else 'awaiting_payment' end
$$;

-- Доска: заказы и заявки. Открытые — все (заказов не больше 500 в показ, флаг
-- orders_more честно говорит, что есть ещё), закрытые — за 30 дней.
create or replace function v4.pipeline_board(p_bot_id uuid, p_now timestamptz default now())
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  with since as (select p_now - interval '30 days' as at),
  o as (
    select x.id, x.no, x.status, x.created_at, x.buyer_id, m.total_minor, m.currency,
           v4.order_pipeline_stage(x.status, m.money_state,
             exists (select 1 from v4.order_items i join v4.products p on p.id = i.product_id
                      where i.bot_id = p_bot_id and i.order_id = x.id and p.track_stock),
             v4.order_step(p_bot_id, x.id)) as stage
      from v4.orders x
      join v4.order_money m on m.order_id = x.id and m.bot_id = x.bot_id
     where x.bot_id = p_bot_id
       and (x.status = 'open' or x.created_at >= (select at from since))
     order by x.created_at desc, x.id desc
     limit 501
  ),
  l as (
    select d.* from v4.leads d
     where d.bot_id = p_bot_id
       and (d.closed_at is null or d.closed_at >= (select at from since))
       and not (d.buyer_id is not null and exists (
             select 1 from v4.orders x where x.bot_id = p_bot_id and x.buyer_id = d.buyer_id
                and x.created_at >= d.created_at))
  )
  select jsonb_build_object(
    'orders', coalesce((select jsonb_agg(jsonb_build_object(
        'order_id', q.id, 'no', q.no, 'stage', q.stage, 'created_at', q.created_at,
        'total_minor', q.total_minor, 'currency', q.currency, 'buyer_id', q.buyer_id,
        'buyer_name', (select b.name from v4.buyers b where b.bot_id = p_bot_id and b.id = q.buyer_id))
        order by q.created_at desc, q.id desc)
      from (select * from o order by created_at desc, id desc limit 500) q), '[]'::jsonb),
    'orders_more', (select count(*) > 500 from o),
    'leads', coalesce((select jsonb_agg(jsonb_build_object(
        'id', d.id, 'stage', d.stage, 'name', d.name, 'contact', d.contact, 'source', d.source,
        'amount_minor', d.amount_minor, 'currency', d.currency, 'note', d.note, 'owner', d.owner,
        'buyer_id', d.buyer_id, 'rev', d.rev, 'created_at', d.created_at,
        'buyer_name', (select b.name from v4.buyers b where b.bot_id = p_bot_id and b.id = d.buyer_id))
        order by d.created_at desc, d.id desc) from l d), '[]'::jsonb))
$$;

-- Перенос заявки v3 (app_settings crm:lead:<id>): покупатель по каналу, если он
-- уже есть в v4; открытая заявка покупателя — не дублируем.
create or replace function v4.carry_lead(
  p_bot_id uuid, p_channel text, p_external_id text, p_stage text, p_name text, p_contact text,
  p_source text, p_amount_minor bigint, p_currency text, p_note text, p_owner text,
  p_created_at timestamptz, p_closed_at timestamptz
) returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  b uuid;
  closing boolean := p_stage in ('won', 'lost');
  n text := left(btrim(coalesce(p_name, '')), 120);
  c text := left(btrim(coalesce(p_contact, '')), 120);
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if p_stage not in ('new', 'in_progress', 'awaiting_payment', 'paid', 'won', 'lost') then return false; end if;
  if p_channel is not null and p_external_id is not null then
    select buyer_id into b from v4.buyer_channels
     where bot_id = p_bot_id and channel = p_channel and external_id = p_external_id;
  end if;
  if n = '' and c = '' and b is null then return false; end if;
  if exists (select 1 from v4.leads where bot_id = p_bot_id and source = 'migration'
               and created_at = p_created_at and name = n and contact = c) then
    return false;
  end if;
  insert into v4.leads (bot_id, buyer_id, stage, name, contact, source, amount_minor, currency,
                        note, owner, created_by, created_at, updated_at, closed_at)
  values (p_bot_id, b, p_stage, n, c, 'migration',
          case when p_amount_minor > 0 then p_amount_minor end,
          case when upper(coalesce(p_currency, '')) ~ '^[A-Z]{3}$' then upper(p_currency) end,
          nullif(left(btrim(coalesce(p_note, '')), 1000), ''),
          nullif(left(btrim(coalesce(p_owner, '')), 80), ''), 'migration',
          coalesce(p_created_at, now()), coalesce(p_created_at, now()),
          case when closing then coalesce(p_closed_at, p_created_at, now()) end)
  on conflict do nothing;
  return found;
end $$;

revoke all on function
  v4.lead_note(text, text),
  v4.lead_on_handoff(),
  v4.lead_on_forget(),
  v4.save_lead(uuid, uuid, integer, text, text, bigint, text, text, text, text),
  v4.move_lead(uuid, uuid, integer, text, text),
  v4.order_pipeline_stage(text, text, boolean, text),
  v4.pipeline_board(uuid, timestamptz),
  v4.carry_lead(uuid, text, text, text, text, text, text, bigint, text, text, text, timestamptz, timestamptz)
  from public, anon, authenticated;
grant execute on function
  v4.lead_note(text, text),
  v4.save_lead(uuid, uuid, integer, text, text, bigint, text, text, text, text),
  v4.move_lead(uuid, uuid, integer, text, text),
  v4.order_pipeline_stage(text, text, boolean, text),
  v4.pipeline_board(uuid, timestamptz),
  v4.carry_lead(uuid, text, text, text, text, text, text, bigint, text, text, text, timestamptz, timestamptz)
  to service_role, tenant_bot;

select v4.bump_schema(131);

-- Проверка (должно вернуть 131, 1 и 2):
-- select v4.schema_version();
-- select count(*) from information_schema.tables where table_schema = 'v4' and table_name = 'leads';
-- select count(*) from pg_trigger where tgname in ('lead_on_handoff', 'lead_on_forget');
