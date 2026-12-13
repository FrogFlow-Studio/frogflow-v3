-- v4/124: оценки товаров и просьба оценить после выдачи, как в v3 (этап 9.4 плана
-- 12.12, модуль review_request).
--
-- В v3 через N дней (settings.review_ask_days, 1–30, по умолчанию 3) после выдачи
-- заказа покупателю уходит одна просьба оценить товар (кнопки 1–5), одна оценка на
-- покупателя и товар (повтор обновляет), право — реально выданная покупка. В v4
-- оценок не было совсем. Теперь:
--  * v4.shops.review_ask_days — N, 1–30;
--  * v4.reviews — оценка 1–5 (и текст из v3) на покупателя и товар;
--  * save_review — оценка из кнопки: только по выданному (fulfilled) заказу с этим
--    товаром, повтор обновляет;
--  * queue_review_asks — днём по поясу магазина (10–20 ч) ставит одно уведомление
--    review_ask на заказ (dedupe review:<заказ>): выдан N…N+3 дня назад, не тестовый,
--    покупатель не заблокирован, в заказе есть товар без его оценки — про первый такой;
--  * product_rating — средняя и число оценок для карточки товара;
--  * carry_review — перенос оценки v3 (покупатель по Telegram id, без перезаписи);
--  * set_review_ask_days / review_ask_days — N из панели и помощника;
--  * reviews_page — список оценок для панели.
-- Денежные таблицы не меняются. Схема только v4.

alter table v4.shops add column if not exists review_ask_days integer not null default 3
  check (review_ask_days between 1 and 30);

create table if not exists v4.reviews (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null,
  buyer_id uuid not null,
  product_id uuid not null,
  order_id uuid,
  rating integer not null check (rating between 1 and 5),
  comment text check (comment is null or length(comment) <= 2000),
  source text not null default 'chat' check (source in ('chat', 'migration')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (bot_id, buyer_id, product_id)
);
create index if not exists reviews_product on v4.reviews (bot_id, product_id);
alter table v4.reviews enable row level security;
drop policy if exists tenant_isolation on v4.reviews;
create policy tenant_isolation on v4.reviews for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.reviews from public, anon, authenticated, tenant_bot;
grant select on v4.reviews to service_role, tenant_bot;

create or replace function v4.set_review_ask_days(p_bot_id uuid, p_days integer)
returns integer language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  d integer;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if p_days is null or p_days < 1 or p_days > 30 then
    raise exception using errcode = 'P0001', message = 'v4:review_ask_days';
  end if;
  update v4.shops set review_ask_days = p_days where bot_id = p_bot_id returning review_ask_days into d;
  if not found then raise exception using errcode = 'P0001', message = 'v4:shop_not_found'; end if;
  return d;
end $$;

-- Оценка из кнопки: право — выданный заказ покупателя с этим товаром. true — записали.
create or replace function v4.save_review(p_bot_id uuid, p_buyer_id uuid, p_product_id uuid, p_rating integer)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  oid uuid;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then return false; end if;
  select o.id into oid
    from v4.orders o join v4.order_items oi on oi.order_id = o.id and oi.bot_id = o.bot_id
    where o.bot_id = p_bot_id and o.buyer_id = p_buyer_id and oi.product_id = p_product_id
      and o.status = 'fulfilled'
    order by o.created_at desc, o.id desc limit 1;
  if oid is null then return false; end if;
  insert into v4.reviews (bot_id, buyer_id, product_id, order_id, rating)
    values (p_bot_id, p_buyer_id, p_product_id, oid, p_rating)
  on conflict (bot_id, buyer_id, product_id) do update
    set rating = excluded.rating, order_id = excluded.order_id, comment = null, source = 'chat',
        updated_at = now();
  return true;
end $$;

create or replace function v4.product_rating(p_bot_id uuid, p_product_id uuid)
returns table (avg numeric, n integer) language sql stable security invoker set search_path = v4, pg_temp as $$
  select round(avg(rating)::numeric, 1), count(*)::integer
    from v4.reviews where bot_id = p_bot_id and product_id = p_product_id
$$;

-- Перенос оценки v3: покупатель — по Telegram id из переноса покупателей (107).
-- Уже есть оценка этого покупателя на товар — не трогаем. true — перенесли.
create or replace function v4.carry_review(p_bot_id uuid, p_telegram_id bigint, p_product_id uuid,
  p_rating integer, p_comment text, p_created_at timestamptz)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  b uuid;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then return false; end if;
  select buyer_id into b from v4.buyer_channels
    where bot_id = p_bot_id and channel = 'telegram' and external_id = p_telegram_id::text;
  if b is null or not exists (select 1 from v4.products where id = p_product_id and bot_id = p_bot_id) then
    return false;
  end if;
  insert into v4.reviews (bot_id, buyer_id, product_id, rating, comment, source, created_at, updated_at)
    values (p_bot_id, b, p_product_id, p_rating, left(nullif(btrim(p_comment), ''), 2000), 'migration',
            coalesce(p_created_at, now()), coalesce(p_created_at, now()))
  on conflict (bot_id, buyer_id, product_id) do nothing;
  return found;
end $$;

create or replace function v4.queue_review_asks(p_bot_id uuid, p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  s v4.shops;
  h integer;
  r record;
  n integer := 0;
begin
  select * into s from v4.shops where bot_id = p_bot_id;
  if s.bot_id is null then return 0; end if;
  h := extract(hour from (p_now at time zone s.timezone))::integer;
  if h < 10 or h >= 20 then return 0; end if;
  for r in
    with done as (
      select o.id as order_id, o.no, o.buyer_id, max(e.created_at) as fulfilled_at
      from v4.orders o
      join v4.order_events e on e.order_id = o.id and e.bot_id = o.bot_id and e.kind = 'fulfilled'
      where o.bot_id = p_bot_id and o.status = 'fulfilled' and not o.is_test
      group by o.id, o.no, o.buyer_id
    )
    select d.order_id, d.no, d.buyer_id, d.fulfilled_at, p.id as product_id, p.title
    from done d
    cross join lateral (
      select p.id, p.title from v4.order_items oi
      join v4.products p on p.id = oi.product_id and p.bot_id = oi.bot_id
      where oi.order_id = d.order_id and oi.bot_id = p_bot_id
        and not exists (select 1 from v4.reviews rv
                        where rv.bot_id = p_bot_id and rv.buyer_id = d.buyer_id and rv.product_id = p.id)
      order by oi.id limit 1
    ) p
    where d.fulfilled_at <= p_now - make_interval(days => s.review_ask_days)
      and d.fulfilled_at >= p_now - make_interval(days => s.review_ask_days + 3)
      and v4.buyer_block(p_bot_id, d.buyer_id) is null
    order by d.fulfilled_at, d.order_id
    limit 200
  loop
    if v4.notify(p_bot_id, 'buyer', 'now', 'review_ask', 'review:' || r.order_id::text, null, r.order_id,
         jsonb_build_object('buyer_id', r.buyer_id, 'product_id', r.product_id, 'title', r.title,
                            'order_no', r.no)) then
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

create or replace function v4.review_ask_days(p_bot_id uuid)
returns integer language sql stable security invoker set search_path = v4, pg_temp as $$
  select review_ask_days from v4.shops where bot_id = p_bot_id
$$;

-- Оценки магазина для панели: новые сверху, страницей; название товара — текущее.
create or replace function v4.reviews_page(p_bot_id uuid, p_offset integer, p_limit integer)
returns table (id uuid, product_id uuid, product_title text, buyer_id uuid, buyer_name text,
               rating integer, comment text, source text, updated_at timestamptz)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select r.id, r.product_id, p.title, r.buyer_id, b.name, r.rating, r.comment, r.source, r.updated_at
    from v4.reviews r
    left join v4.products p on p.id = r.product_id and p.bot_id = r.bot_id
    left join v4.buyers b on b.id = r.buyer_id and b.bot_id = r.bot_id
   where r.bot_id = p_bot_id
   order by r.updated_at desc, r.id desc
  offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 200)
$$;

revoke all on function v4.set_review_ask_days(uuid, integer) from public, anon, authenticated;
revoke all on function v4.save_review(uuid, uuid, uuid, integer) from public, anon, authenticated;
revoke all on function v4.product_rating(uuid, uuid) from public, anon, authenticated;
revoke all on function v4.carry_review(uuid, bigint, uuid, integer, text, timestamptz) from public, anon, authenticated;
revoke all on function v4.queue_review_asks(uuid, timestamptz) from public, anon, authenticated;
grant execute on function v4.set_review_ask_days(uuid, integer) to service_role, tenant_bot;
grant execute on function v4.save_review(uuid, uuid, uuid, integer) to service_role, tenant_bot;
grant execute on function v4.product_rating(uuid, uuid) to service_role, tenant_bot;
grant execute on function v4.carry_review(uuid, bigint, uuid, integer, text, timestamptz) to service_role, tenant_bot;
grant execute on function v4.queue_review_asks(uuid, timestamptz) to service_role;
revoke all on function v4.review_ask_days(uuid) from public, anon, authenticated;
revoke all on function v4.reviews_page(uuid, integer, integer) from public, anon, authenticated;
grant execute on function v4.review_ask_days(uuid) to service_role, tenant_bot;
grant execute on function v4.reviews_page(uuid, integer, integer) to service_role, tenant_bot;

select v4.bump_schema(124);

-- Проверка (должно вернуть 124 и 1):
-- select v4.schema_version();
-- select count(*) from information_schema.tables where table_schema = 'v4' and table_name = 'reviews';
