-- Среда 9 декабря: номер платежа в поиске, итог дня один раз, галочки уведомлений.
-- pg_trgm не включаем. Схема только v4. Файлы 001–074 не меняются.

create or replace function v4.panel_search(
  p_bot_id uuid, p_q text, p_limit integer default 5
) returns jsonb
language sql stable security invoker set search_path = v4, pg_temp as $$
  with q as (
    select btrim(coalesce(p_q, '')) as raw,
           '%' || replace(replace(replace(btrim(coalesce(p_q, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pat,
           case when btrim(coalesce(p_q, '')) ~ '^#?[0-9]{1,9}$'
                then ltrim(btrim(p_q), '#')::bigint end as no,
           least(greatest(coalesce(p_limit, 5), 1), 20) as lim
  ),
  o as (
    select x.id, x.no, x.currency, x.total_minor, x.created_at, b.name as buyer_name
    from v4.orders x
    left join v4.buyers b on b.bot_id = x.bot_id and b.id = x.buyer_id
    cross join q
    where x.bot_id = p_bot_id and q.raw <> ''
      and (
        x.no = q.no
        or (q.no is null and length(q.raw) >= 2 and b.name ilike q.pat)
        or (length(q.raw) >= 2 and exists (
          select 1 from v4.ledger l
          where l.bot_id = x.bot_id and l.order_id = x.id and l.kind = 'payment'
            and l.external_ref ilike q.pat
        ))
      )
    order by (x.no = q.no) desc nulls last, x.created_at desc, x.id desc
    limit (select lim + 1 from q)
  ),
  p as (
    select x.id, x.title, x.base_price_minor
    from v4.products x cross join q
    where x.bot_id = p_bot_id and x.parent_id is null and q.raw <> '' and x.title ilike q.pat
    order by x.title, x.id
    limit (select lim + 1 from q)
  ),
  b as (
    select x.id, x.name, x.created_at,
           (select string_agg(c.channel || ':' || c.external_id, ', ' order by c.channel, c.external_id)
              from v4.buyer_channels c where c.bot_id = p_bot_id and c.buyer_id = x.id) as contacts
    from v4.buyers x cross join q
    where x.bot_id = p_bot_id and length(q.raw) >= 2
      and (x.name ilike q.pat or exists (
             select 1 from v4.buyer_channels c
              where c.bot_id = p_bot_id and c.buyer_id = x.id and c.external_id ilike q.pat))
    order by x.created_at desc, x.id desc
    limit (select lim + 1 from q)
  )
  select jsonb_build_object(
    'orders', coalesce((select jsonb_agg(jsonb_build_object(
        'order_id', s.id, 'no', s.no, 'currency', s.currency, 'total_minor', s.total_minor,
        'buyer_name', s.buyer_name)
        order by (s.no = (select no from q)) desc nulls last, s.created_at desc, s.id desc)
      from (select * from o order by (o.no = (select no from q)) desc nulls last, o.created_at desc, o.id desc limit (select lim from q)) s), '[]'::jsonb),
    'orders_more', (select count(*) from o) > (select lim from q),
    'products', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'title', s.title, 'price_minor', s.base_price_minor) order by s.title, s.id)
      from (select * from p order by p.title, p.id limit (select lim from q)) s), '[]'::jsonb),
    'products_more', (select count(*) from p) > (select lim from q),
    'buyers', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'contacts', s.contacts) order by s.created_at desc, s.id desc)
      from (select * from b order by b.created_at desc, b.id desc limit (select lim from q)) s), '[]'::jsonb),
    'buyers_more', (select count(*) from b) > (select lim from q)
  )
$$;

create table if not exists v4.day_summaries (
  bot_id uuid not null references v4.shops (bot_id),
  day date not null,
  claimed_at timestamptz not null default now(),
  primary key (bot_id, day)
);
alter table v4.day_summaries enable row level security;
create policy tenant_isolation on v4.day_summaries for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.day_summaries from public, anon, authenticated;
grant select, insert on v4.day_summaries to service_role, tenant_bot;

create or replace function v4.claim_day_summary(p_bot_id uuid, p_now timestamptz default now())
returns jsonb language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  tz text;
  today date;
  won boolean;
  orders integer;
  paid jsonb;
begin
  select s.timezone into tz from v4.shops s where s.bot_id = p_bot_id;
  if tz is null then return null; end if;
  if v4.seller_quiet(p_bot_id, p_now) then
    return jsonb_build_object('wait', true);
  end if;
  today := (p_now at time zone tz)::date;
  insert into v4.day_summaries (bot_id, day) values (p_bot_id, today)
  on conflict do nothing;
  get diagnostics won = row_count;
  if not won then return jsonb_build_object('wait', false, 'repeat', true); end if;
  select count(*)::integer into orders
  from v4.orders o
  where o.bot_id = p_bot_id and not o.is_test
    and (o.created_at at time zone tz)::date = today;
  select coalesce(jsonb_object_agg(t.currency, t.amount), '{}'::jsonb) into paid
  from (
    select l.currency, sum(l.amount_minor)::bigint as amount
    from v4.ledger l
    where l.bot_id = p_bot_id and l.book = 'sales' and l.kind = 'payment'
      and (l.created_at at time zone tz)::date = today
    group by l.currency
  ) t;
  return jsonb_build_object('wait', false, 'repeat', false, 'orders', orders, 'paid', paid);
end $$;

alter table v4.shops
  add column if not exists notify_receipts boolean not null default true,
  add column if not exists notify_questions boolean not null default true,
  add column if not exists notify_orders boolean not null default true,
  add column if not exists notify_stock boolean not null default true;

grant update (notify_receipts, notify_questions, notify_orders, notify_stock) on v4.shops to service_role, tenant_bot;

create or replace function v4.notify_allowed(p_bot_id uuid, p_kind text)
returns boolean language sql stable security invoker set search_path = v4, pg_temp as $$
  select case p_kind
    when 'receipts' then s.notify_receipts
    when 'questions' then s.notify_questions
    when 'orders' then s.notify_orders
    when 'stock' then s.notify_stock
    else true
  end
  from v4.shops s where s.bot_id = p_bot_id
$$;

create or replace function v4.set_notify_prefs(
  p_bot_id uuid, p_receipts boolean, p_questions boolean, p_orders boolean, p_stock boolean
) returns boolean language sql security invoker set search_path = v4, pg_temp as $$
  with u as (
    update v4.shops set
      notify_receipts = p_receipts,
      notify_questions = p_questions,
      notify_orders = p_orders,
      notify_stock = p_stock
    where bot_id = p_bot_id
    returning 1
  )
  select exists (select 1 from u)
$$;

revoke all on function v4.claim_day_summary(uuid, timestamptz) from public, anon, authenticated;
revoke all on function v4.notify_allowed(uuid, text) from public, anon, authenticated;
revoke all on function v4.set_notify_prefs(uuid, boolean, boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function v4.claim_day_summary(uuid, timestamptz) to service_role, tenant_bot;
grant execute on function v4.notify_allowed(uuid, text) to service_role, tenant_bot;
grant execute on function v4.set_notify_prefs(uuid, boolean, boolean, boolean, boolean) to service_role, tenant_bot;

-- Проверка (должна вернуть 1):
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname = 'claim_day_summary';
