-- Правки разбора недели. Схема только v4. Файлы 001–034 не меняем.
-- Физический товар — отдельный признак. Доступ, уроки и деньги по валютам
-- считаются здесь. На боевую базу этот файл ставит отдельное «да».

alter table v4.products add column physical boolean not null default false;
update v4.products set physical = true where track_stock;

-- Складской товар — физический. Торт без учёта остатка остаётся physical = true,
-- если его так записали: триггер не снимает признак.
create or replace function v4.product_mark_physical() returns trigger
language plpgsql as $$
begin
  if new.track_stock then new.physical := true; end if;
  return new;
end $$;

create trigger products_mark_physical
  before insert or update of track_stock on v4.products
  for each row execute function v4.product_mark_physical();

alter table v4.receipts add column body bytea;

create or replace function v4.buyer_language(p_bot_id uuid, p_channel text, p_external_id text)
returns text language sql stable as $$
  select b.language
  from v4.buyer_channels c
  join v4.buyers b on b.bot_id = c.bot_id and b.id = c.buyer_id
  where c.bot_id = p_bot_id and c.channel = p_channel and c.external_id = p_external_id
$$;

-- Цифровой и физический не кладутся в одну корзину. Признак — physical, не склад.
create or replace function v4.order_item_same_shelf() returns trigger
language plpgsql as $$
begin
  if exists (
    select 1
    from v4.order_items oi
    join v4.products other on other.id = oi.product_id and other.bot_id = oi.bot_id
    join v4.products mine on mine.id = new.product_id and mine.bot_id = new.bot_id
    where oi.order_id = new.order_id
      and oi.id is distinct from new.id
      and other.physical is distinct from mine.physical
  ) then
    raise exception using errcode = 'P0001', message = 'v4:mixed_cart';
  end if;
  return new;
end $$;

-- Срок изготовления смотрит на физический товар, даже если остаток не считают.
create or replace function v4.set_fulfillment(
  p_bot_id uuid, p_order_id uuid, p_on date, p_zone text, p_address text, p_flower jsonb default null
) returns boolean language plpgsql as $$
declare
  tz text;
  lead integer;
  earliest date;
begin
  if p_on is not null then
    select s.timezone into tz from v4.shops s where s.bot_id = p_bot_id;
    select coalesce(max(p.lead_days), 0) into lead
    from v4.order_items oi
    join v4.products p on p.id = oi.product_id and p.bot_id = oi.bot_id
    where oi.order_id = p_order_id and oi.bot_id = p_bot_id and p.physical;
    earliest := ((now() at time zone coalesce(tz, 'Asia/Almaty'))::date + coalesce(lead, 0));
    if p_on < earliest then
      raise exception using errcode = 'P0001', message = 'v4:date_early';
    end if;
  end if;
  update v4.orders set
    fulfill_on = p_on,
    fulfill_zone = p_zone,
    fulfill_address = p_address,
    flower = p_flower
  where id = p_order_id and bot_id = p_bot_id;
  return found;
end $$;

-- Лист ожидания: ключ включает номер поступления, следующее поступление снова пишет.
create or replace function v4.notify_waitlist(p_bot_id uuid, p_product_id uuid)
returns integer language plpgsql as $$
declare
  w record;
  title text;
  move bigint;
  n integer := 0;
begin
  select p.title into title from v4.products p where p.id = p_product_id and p.bot_id = p_bot_id;
  select m.id into move
  from v4.stock_moves m
  where m.bot_id = p_bot_id and m.product_id = p_product_id and m.reason = 'receipt' and m.delta > 0
  order by m.id desc
  limit 1;
  for w in
    select buyer_id from v4.waitlist
    where bot_id = p_bot_id and product_id = p_product_id
    order by buyer_id
  loop
    if v4.notify(p_bot_id, 'buyer', 'now', 'waitlist_back',
                 'waitlist_back:' || p_product_id::text || ':' || w.buyer_id::text || ':' || coalesce(move, 0)::text,
                 null, null,
                 jsonb_build_object('buyer_id', w.buyer_id, 'product_id', p_product_id, 'title', title))
    then
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- Предыдущий урок должен быть в прогрессе. Первый урок курса открыт сразу.
create or replace function v4.lesson_reached(p_buyer_id uuid, p_lesson_id uuid)
returns boolean language sql stable as $$
  select not exists (
    select 1
    from v4.lessons cur
    join v4.lessons prev
      on prev.product_id = cur.product_id and prev.bot_id = cur.bot_id
     and prev.position = (
       select max(p2.position) from v4.lessons p2
       where p2.product_id = cur.product_id and p2.bot_id = cur.bot_id and p2.position < cur.position
     )
    where cur.id = p_lesson_id
      and not exists (
        select 1 from v4.lesson_progress g
        where g.lesson_id = prev.id and g.buyer_id = p_buyer_id
      )
  )
$$;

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

create or replace function v4.submit_quiz(
  p_bot_id uuid, p_buyer_id uuid, p_lesson_id uuid, p_passed boolean, p_by text
) returns uuid language plpgsql as $$
declare
  prod uuid;
  n integer;
begin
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
  if exists (
    select 1 from v4.quiz_attempts q
    where q.buyer_id = p_buyer_id and q.lesson_id = p_lesson_id and q.paused
  ) then
    raise exception using errcode = 'P0001', message = 'v4:quiz_paused';
  end if;
  select coalesce(max(q.n), 0) + 1 into n
  from v4.quiz_attempts q
  where q.buyer_id = p_buyer_id and q.lesson_id = p_lesson_id;
  insert into v4.quiz_attempts (bot_id, buyer_id, lesson_id, n, passed, paused, created_by)
  values (p_bot_id, p_buyer_id, p_lesson_id, n, coalesce(p_passed, false), false, p_by);
  if p_passed then
    insert into v4.lesson_progress (bot_id, buyer_id, lesson_id)
    values (p_bot_id, p_buyer_id, p_lesson_id)
    on conflict do nothing;
    return v4.next_lesson(p_lesson_id);
  end if;
  return null;
end $$;

-- Сброс обнуляет попытки, а не только снимает паузу.
-- Строка p_by — подпись в журнале. Чужой магазин сессии не проходит.
create or replace function v4.reset_quiz(
  p_bot_id uuid, p_buyer_id uuid, p_lesson_id uuid, p_by text
) returns boolean language plpgsql as $$
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if p_by is null or p_by not like 'seller:%' or length(p_by) <= 7 then
    raise exception using errcode = 'P0001', message = 'v4:not_seller';
  end if;
  delete from v4.quiz_attempts
  where bot_id = p_bot_id and buyer_id = p_buyer_id and lesson_id = p_lesson_id;
  return true;
end $$;

create or replace function v4.pause_quiz(
  p_bot_id uuid, p_buyer_id uuid, p_lesson_id uuid, p_by text
) returns boolean language plpgsql as $$
declare
  n integer;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if p_by is null or p_by not like 'seller:%' or length(p_by) <= 7 then
    raise exception using errcode = 'P0001', message = 'v4:not_seller';
  end if;
  if not exists (select 1 from v4.lessons where id = p_lesson_id and bot_id = p_bot_id) then
    raise exception using errcode = 'P0001', message = 'v4:product_not_found';
  end if;
  select coalesce(max(q.n), 0) + 1 into n
  from v4.quiz_attempts q
  where q.buyer_id = p_buyer_id and q.lesson_id = p_lesson_id;
  insert into v4.quiz_attempts (bot_id, buyer_id, lesson_id, n, passed, paused, created_by)
  values (p_bot_id, p_buyer_id, p_lesson_id, n, false, true, p_by);
  return true;
end $$;

-- Снятый возвратом доступ не продлевается.
create or replace function v4.extend_access(
  p_bot_id uuid, p_access_id uuid, p_ends_at timestamptz, p_by text
) returns uuid language plpgsql as $$
declare
  a v4.access;
  nid uuid;
begin
  select * into a from v4.access where id = p_access_id and bot_id = p_bot_id;
  if not found then raise exception using errcode = 'P0001', message = 'v4:access_not_found'; end if;
  if a.status <> 'active' then
    raise exception using errcode = 'P0001', message = 'v4:access_revoked';
  end if;
  if a.ends_at is null or p_ends_at is null or p_ends_at <= a.ends_at then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  insert into v4.access (
    bot_id, buyer_id, product_id, kind, status, source, starts_at, ends_at, created_by)
  values (
    a.bot_id, a.buyer_id, a.product_id, a.kind, 'active', 'manual', a.ends_at, p_ends_at, p_by)
  returning id into nid;
  insert into v4.access_events (bot_id, access_id, kind, ends_at, created_by)
  values (p_bot_id, nid, 'extended', p_ends_at, p_by);
  return nid;
end $$;

-- Чек хранит байты. Пустой файл не пишется.
create or replace function v4.submit_receipt_file(
  p_bot_id uuid, p_order_id uuid, p_storage_path text, p_fingerprint text,
  p_body_hex text, p_hint text default null, p_created_by text default 'bot'
) returns v4.receipts language plpgsql as $$
declare
  o v4.orders;
  prev_no bigint;
  reason text := p_hint;
  r v4.receipts;
  raw bytea;
begin
  if coalesce(p_body_hex, '') = '' then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  raw := decode(p_body_hex, 'hex');
  if octet_length(raw) = 0 then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  select * into o from v4.orders where id = p_order_id and bot_id = p_bot_id;
  if not found then raise exception using errcode = 'P0001', message = 'v4:order_not_found'; end if;
  select o2.no into prev_no from v4.receipts rc join v4.orders o2 on o2.id = rc.order_id
  where rc.bot_id = p_bot_id and rc.fingerprint = lower(p_fingerprint)
  order by rc.submitted_at, rc.id limit 1;
  if prev_no is not null then
    reason := concat_ws('; ', 'тот же чек уже был в заказе №' || prev_no, reason);
  end if;
  insert into v4.receipts (bot_id, order_id, storage_path, fingerprint, suspicious_reason, body)
  values (p_bot_id, o.id, p_storage_path, lower(p_fingerprint), reason, raw)
  returning * into r;
  insert into v4.order_events (bot_id, order_id, kind, detail, created_by)
  values (p_bot_id, o.id, 'receipt_submitted',
          jsonb_build_object('receipt_id', r.id, 'suspicious', reason, 'bytes', octet_length(raw)),
          p_created_by);
  return r;
end $$;

-- Фото всех товаров магазина одним чтением.
create or replace function v4.product_photos(p_bot_id uuid)
returns jsonb language sql stable as $$
  select coalesce(jsonb_object_agg(
    p.id::text,
    ((p.photo_paths || coalesce(par.photo_paths, '{}'))[1] is not null)
  ), '{}'::jsonb)
  from v4.products p
  left join v4.products par on par.id = p.parent_id and par.bot_id = p.bot_id
  where p.bot_id = p_bot_id
$$;

-- Долг, переплата и книги — по валютам, по всем заказам магазина, с возвратами.
create or replace function v4.money_by_currency(p_bot_id uuid)
returns jsonb language sql stable as $$
  select jsonb_build_object(
    'due', coalesce((
      select jsonb_agg(jsonb_build_object('currency', currency, 'minor', due) order by currency)
      from (
        select o.currency,
               sum(greatest(o.total_minor - v4.order_paid_minor(o.id, o.currency), 0)) due
        from v4.orders o
        where o.bot_id = p_bot_id and o.status not in ('cancelled')
        group by o.currency
        having sum(greatest(o.total_minor - v4.order_paid_minor(o.id, o.currency), 0)) > 0
      ) d
    ), '[]'::jsonb),
    'over', coalesce((
      select jsonb_agg(jsonb_build_object('currency', currency, 'minor', extra_minor) order by currency)
      from (
        select o.currency,
               sum(greatest(v4.order_paid_minor(o.id, o.currency) - o.total_minor, 0)) extra_minor
        from v4.orders o
        where o.bot_id = p_bot_id and o.status not in ('cancelled')
        group by o.currency
        having sum(greatest(v4.order_paid_minor(o.id, o.currency) - o.total_minor, 0)) > 0
      ) d
    ), '[]'::jsonb),
    'books', coalesce((
      select jsonb_agg(jsonb_build_object('book', book, 'currency', currency, 'minor', minor)
                       order by book, currency)
      from (
        select l.book, l.currency,
               sum(l.amount_minor) minor
        from v4.ledger l
        where l.bot_id = p_bot_id and l.book in ('sales', 'billing')
          and l.kind in ('payment', 'refund', 'chargeback', 'correction')
        group by l.book, l.currency
      ) b
    ), '[]'::jsonb)
  )
$$;

-- Стол: валюты отдельно, пустой кошелёк только если им пользовались,
-- предполёт считается один раз, оплата без заказа и чужая валюта тоже видны.
create or replace function v4.operator_desk(p_now timestamptz default now())
returns jsonb language sql stable as $$
  select jsonb_build_object(
    'unbooked', coalesce((
      select jsonb_agg(item order by item->>'id')
      from (
        select jsonb_build_object(
            'id', c.id, 'bot_id', c.bot_id, 'order_id', c.order_id, 'order_no', o.no,
            'buyer_id', c.buyer_id, 'buyer_name', b.name, 'kind', c.kind) as item
        from v4.cases c
        left join v4.orders o on o.bot_id = c.bot_id and o.id = c.order_id
        left join v4.buyers b on b.bot_id = c.bot_id and b.id = c.buyer_id
        where c.status = 'open' and c.kind in ('payment_on_closed', 'currency_mismatch')
        union all
        select jsonb_build_object(
            'id', l.id::text, 'bot_id', l.bot_id, 'order_id', null, 'order_no', null,
            'buyer_id', null, 'buyer_name', null, 'kind', 'payment_without_order')
        from v4.ledger l
        where l.order_id is null and l.book = 'sales' and l.kind = 'payment'
      ) u
    ), '[]'::jsonb),
    'silence', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', c.id, 'bot_id', c.bot_id, 'buyer_id', c.buyer_id, 'buyer_name', b.name)
        order by c.created_at, c.id)
      from v4.cases c
      left join v4.buyers b on b.bot_id = c.bot_id and b.id = c.buyer_id
      where c.status = 'open' and c.kind = 'handoff' and c.dedupe_key like 'unanswered:%'
        and c.created_at <= p_now), '[]'::jsonb),
    'wallet_empty', coalesce((
      select jsonb_agg(jsonb_build_object('bot_id', w.bot_id, 'balance_micro_usd', w.balance_micro_usd)
        order by w.bot_id)
      from v4.ai_wallet w
      where w.balance_micro_usd = 0 and w.empty_at is not null), '[]'::jsonb),
    'channel', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'bot_id', c.bot_id)
        order by c.created_at, c.id)
      from v4.cases c
      where c.status = 'open' and c.kind = 'channel_down'), '[]'::jsonb),
    'preflight', coalesce((
      select jsonb_agg(jsonb_build_object('bot_id', s.bot_id, 'blockers', p.pf->'blockers')
        order by s.bot_id)
      from v4.shops s
      cross join lateral (select v4.shop_preflight(s.bot_id) as pf) p
      where jsonb_array_length(coalesce(p.pf->'blockers', '[]'::jsonb)) > 0
    ), '[]'::jsonb),
    'delivery', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', c.id, 'bot_id', c.bot_id, 'order_no', o.no, 'buyer_id', c.buyer_id, 'buyer_name', b.name)
        order by c.created_at, c.id)
      from v4.cases c
      left join v4.orders o on o.bot_id = c.bot_id and o.id = c.order_id
      left join v4.buyers b on b.bot_id = c.bot_id and b.id = c.buyer_id
      where c.status = 'open' and c.kind = 'delivery_failed'), '[]'::jsonb),
    'books', coalesce((
      select jsonb_agg(jsonb_build_object('book', book, 'currency', currency, 'minor', minor)
                       order by book, currency)
      from (
        select l.book, l.currency, sum(l.amount_minor) minor
        from v4.ledger l
        where l.book in ('sales', 'billing')
          and l.kind in ('payment', 'refund', 'chargeback', 'correction')
        group by l.book, l.currency
      ) b
    ), '[]'::jsonb),
    'confirmed_invoices', (select count(*) from v4.invoices where status = 'confirmed'),
    'unpaid_invoices', (
      select count(*) from v4.invoices i
      where i.status = 'confirmed'
        and not exists (
          select 1 from v4.ledger l
          where l.invoice_id = i.id and l.book = 'billing' and l.kind = 'payment')))
$$;

revoke all on function
  v4.lesson_reached(uuid, uuid),
  v4.submit_receipt_file(uuid, uuid, text, text, text, text, text),
  v4.product_photos(uuid),
  v4.money_by_currency(uuid),
  v4.buyer_language(uuid, text, text),
  v4.operator_desk(timestamptz)
  from public, anon, authenticated;
grant execute on function
  v4.lesson_reached(uuid, uuid),
  v4.submit_receipt_file(uuid, uuid, text, text, text, text, text),
  v4.product_photos(uuid),
  v4.money_by_currency(uuid),
  v4.buyer_language(uuid, text, text)
  to service_role, tenant_bot;
grant execute on function v4.operator_desk(timestamptz) to service_role;
revoke all on function v4.operator_desk(timestamptz) from tenant_bot;
grant delete on v4.quiz_attempts to service_role, tenant_bot;

-- Проверка (должна вернуть признак, функции и колонку чека):
-- select (select count(*) from information_schema.columns
--          where table_schema = 'v4' and table_name = 'products' and column_name = 'physical') as physical,
--        (select count(*) from information_schema.columns
--          where table_schema = 'v4' and table_name = 'receipts' and column_name = 'body') as body,
--        (select count(distinct proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--          where n.nspname = 'v4' and proname in
--            ('lesson_reached','submit_receipt_file','product_photos','money_by_currency','operator_desk'));
