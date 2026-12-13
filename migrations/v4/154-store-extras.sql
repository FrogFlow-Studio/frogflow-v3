-- v4/154: витрина и Mini App магазина v4 видят всё, что есть в v4 (вопрос 3,
-- 13.12: «Mini App обязателен, как в v3»). store_products (081) отдаёт товары
-- без разделов, акций, наборов, оценок и предзаказа — на сайте магазина v4 их
-- не было, а цена акции в чате и в заказе была, на витрине — нет. Здесь одно
-- чтение «всего остального» для витрины: разделы (153), по каждому продаваемому
-- товару — разделы, предзаказ (106), цена по акции (132), оценка (124), набор
-- (122) и «С этим берут» (064). Только чтение, схема только v4.

create or replace function v4.store_extras(p_bot_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  with s as (select base_currency, timezone from v4.shops where bot_id = p_bot_id),
  live as (
    select p.* from v4.products p
     where p.bot_id = p_bot_id and p.status = 'active' and p.archived_at is null
  )
  select jsonb_build_object(
    'categories', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'parent_id', c.parent_id, 'is_visible', c.is_visible)
        order by c.sort_order, c.name, c.id)
      from v4.categories c where c.bot_id = p_bot_id), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'category_ids', to_jsonb(p.category_ids),
        'preorder', p.preorder,
        'preorder_from', p.preorder_from,
        -- Цена покупателя с акцией — та же, что посчитает заказ (v4.price_minor).
        'offer', (select jsonb_build_object(
            'percent', lo.percent, 'ends_at', lo.ends_at,
            'left', case when lo.qty_limit is null then null
                         else greatest(0, lo.qty_limit - v4.limited_offer_sold(p_bot_id, lo.id)) end,
            'tz', s.timezone,
            'price_minor', v4.price_minor(p_bot_id, p.id, s.base_currency),
            'list_minor', v4.list_price_minor(p_bot_id, p.id, s.base_currency))
          from v4.active_limited_offer(p_bot_id, p.id) lo),
        'rating', (select case when r.n > 0 then jsonb_build_object('avg', r.avg, 'count', r.n) end
                     from v4.product_rating(p_bot_id, p.id) r),
        'bundle', case when exists (select 1 from v4.bundles b
                                     where b.bot_id = p_bot_id and b.product_id = p.id and b.active)
          then v4.product_bundle(p_bot_id, p.id) || jsonb_build_object('parts_minor',
            (select sum(c.base_price_minor * bp.qty)
               from v4.bundle_parts(p_bot_id, p.id) bp
               join v4.products c on c.bot_id = p_bot_id and c.id = bp.product_id)) end,
        'pairs', coalesce((select jsonb_agg(l.related_id order by l.position)
                             from v4.product_links l
                            where l.bot_id = p_bot_id and l.product_id = p.id), '[]'::jsonb))
        order by p.created_at, p.id)
      from live p), '[]'::jsonb))
  from s
$$;

-- Оценки товара на его странице (124): оценку ставит только получивший заказ, так
-- что каждая — подтверждённая покупка. Имя — как его записал покупатель; страница
-- сокращает его сама. p_limit + 1 строк — чтобы знать, есть ли ещё.
create or replace function v4.store_reviews(p_bot_id uuid, p_product_id uuid, p_rating integer,
  p_offset integer, p_limit integer)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id, 'rating', q.rating, 'comment', q.comment, 'created_at', q.updated_at,
      'buyer', q.name) order by q.updated_at desc, q.id desc), '[]'::jsonb)
  from (
    select r.id, r.rating, r.comment, r.updated_at, b.name
      from v4.reviews r
      left join v4.buyers b on b.bot_id = r.bot_id and b.id = r.buyer_id
     where r.bot_id = p_bot_id and r.product_id = p_product_id
       and (p_rating is null or r.rating = p_rating)
     order by r.updated_at desc, r.id desc
    offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 50) + 1
  ) q
$$;

-- «Мои заказы» и «Мои баллы» Mini App и сайта (вход через Telegram): последние 30
-- заказов покупателя (без пробных) с составом и состоянием, баланс и проценты
-- баллов, итоги приглашений, последние 10 обращений. Состояние — как в «Мои заказы» чата (150).
create or replace function v4.buyer_page(p_bot_id uuid, p_buyer_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object(
    'currency', s.base_currency,
    'points', jsonb_build_object('balance', v4.points_balance(p_bot_id, p_buyer_id),
      'earn_pct', s.points_earn_pct, 'redeem_pct', s.points_redeem_pct),
    'invite', (select jsonb_build_object('came', r.came, 'bought', r.bought)
                 from v4.referral_stats(p_bot_id, p_buyer_id) r),
    -- Обращения (127): номер, статус, тема и оценка; заметок команды здесь нет.
    'tickets', coalesce((select jsonb_agg(jsonb_build_object('no', t.no, 'status', t.status,
        'subject', left(t.subject, 120), 'updated_at', t.updated_at, 'rating', t.rating)
        order by t.updated_at desc, t.id desc)
      from (select * from v4.tickets
             where bot_id = p_bot_id and buyer_id = p_buyer_id
             order by updated_at desc, id desc limit 10) t), '[]'::jsonb),
    'tickets_total', (select count(*) from v4.tickets
                       where bot_id = p_bot_id and buyer_id = p_buyer_id),
    'orders', coalesce((select jsonb_agg(jsonb_build_object(
        'id', q.id, 'no', q.no, 'total_minor', q.total_minor, 'currency', q.currency,
        'created_at', q.created_at, 'state', q.state, 'items', q.items)
        order by q.created_at desc, q.id desc)
      from (
        select o.id, o.no, o.total_minor, o.currency, o.created_at,
          case
            when o.status = 'fulfilled' then 'fulfilled'
            when o.status = 'cancelled' then 'cancelled'
            when o.status = 'expired' then 'expired'
            when exists (select 1 from v4.receipts r where r.order_id = o.id and r.status = 'waiting')
              then 'review'
            when m.money_state in ('paid', 'overpaid') then 'paid'
            when m.money_state = 'partial' then 'partial'
            else 'unpaid' end as state,
          (select coalesce(jsonb_agg(jsonb_build_object('product_id', g.product_id,
                    'title', g.title, 'qty', g.n) order by g.first_id), '[]'::jsonb)
             from (select i.product_id, i.title, count(*) as n, min(i.id) as first_id
                     from v4.order_items i
                    where i.bot_id = o.bot_id and i.order_id = o.id
                    group by i.product_id, i.title) g) as items
        from v4.orders o
        join v4.order_money m on m.order_id = o.id
        where o.bot_id = p_bot_id and o.buyer_id = p_buyer_id and not o.is_test
        order by o.created_at desc, o.id desc
        limit 30
      ) q), '[]'::jsonb))
  from v4.shops s where s.bot_id = p_bot_id
$$;

-- Корзина с сайта → бот v4 (как web_cart_handoffs v3): сайт кладёт позиции под
-- одноразовый токен (в базе только sha256), покупатель открывает
-- t.me/<бот>?start=wc_<токен>, бот забирает позиции один раз и показывает корзину.
create table if not exists v4.cart_handoffs (
  token_sha256 text primary key check (token_sha256 ~ '^[0-9a-f]{64}$'),
  bot_id uuid not null references v4.shops (bot_id),
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 40),
  expires_at timestamptz not null,
  claimed_at timestamptz,
  claimed_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists cart_handoffs_expires on v4.cart_handoffs (expires_at);
alter table v4.cart_handoffs enable row level security;
drop policy if exists tenant_isolation on v4.cart_handoffs;
create policy tenant_isolation on v4.cart_handoffs for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.cart_handoffs from public, anon, authenticated, tenant_bot;
grant select on v4.cart_handoffs to service_role, tenant_bot;

create or replace function v4.create_cart_handoff(p_bot_id uuid, p_token_sha256 text, p_items jsonb)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
begin
  if v4.current_bot_id() <> p_bot_id then raise exception 'v4:foreign_bot'; end if;
  insert into v4.cart_handoffs (token_sha256, bot_id, items, expires_at)
  values (p_token_sha256, p_bot_id, p_items, now() + interval '24 hours');
  return true;
end $$;

-- Забрать позиции один раз: условная отметка, выигравший получает items. Чужой,
-- старый или уже забранный токен — null.
create or replace function v4.claim_cart_handoff(p_bot_id uuid, p_token_sha256 text, p_buyer_id uuid)
returns jsonb language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  got jsonb;
begin
  if v4.current_bot_id() <> p_bot_id then raise exception 'v4:foreign_bot'; end if;
  update v4.cart_handoffs set claimed_at = now(), claimed_by = p_buyer_id
   where token_sha256 = p_token_sha256 and bot_id = p_bot_id
     and claimed_at is null and expires_at > now()
  returning items into got;
  return got;
end $$;

revoke all on function v4.create_cart_handoff(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function v4.claim_cart_handoff(uuid, text, uuid) from public, anon, authenticated;
grant execute on function v4.create_cart_handoff(uuid, text, jsonb) to service_role, tenant_bot;
grant execute on function v4.claim_cart_handoff(uuid, text, uuid) to service_role, tenant_bot;

-- Сертификат курса (033) — с кодом проверки, как в v3 (/s/<магазин>/cert/<код>):
-- 12 знаков без похожих букв и цифр. Номер — порядок выдачи в магазине.
create or replace function v4.certificate_code() returns text language sql volatile as $$
  select string_agg(substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', 1 + floor(random() * 32)::integer, 1), '')
    from generate_series(1, 12)
$$;
alter table v4.certificates add column if not exists code text;
update v4.certificates set code = v4.certificate_code() where code is null;
alter table v4.certificates alter column code set default v4.certificate_code();
alter table v4.certificates alter column code set not null;
create unique index if not exists certificates_code on v4.certificates (bot_id, code);

-- Уведомление ученику (101) несёт код: в сообщении — ссылка на страницу проверки.
create or replace function v4.certificate_to_buyer() returns trigger
language plpgsql security definer set search_path = v4, pg_temp as $$
declare t text;
begin
  select p.title into t from v4.products p where p.bot_id = new.bot_id and p.id = new.product_id;
  perform v4.notify(new.bot_id, 'buyer', 'now', 'certificate',
    'certificate:' || new.buyer_id || ':' || new.product_id, null, null,
    jsonb_build_object('buyer_id', new.buyer_id, 'holder', new.holder,
                       'title', coalesce(t, ''), 'product_id', new.product_id,
                       'code', new.code));
  return new;
end $$;
revoke all on function v4.certificate_to_buyer() from public, anon, authenticated, tenant_bot;

-- Сертификат по коду для страницы проверки: имя, курс, дата, номер; отозван —
-- если доступ к курсу у ученика отозван (возврат, отмена).
create or replace function v4.certificate_by_code(p_bot_id uuid, p_code text)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object(
    'code', c.code, 'student', c.holder, 'course', p.title, 'issued_at', c.issued_at,
    'no', (select count(*) from v4.certificates x
            where x.bot_id = c.bot_id and (x.issued_at, x.code) <= (c.issued_at, c.code)),
    'revoked', not exists (select 1 from v4.access a
                            where a.bot_id = c.bot_id and a.buyer_id = c.buyer_id
                              and a.product_id = c.product_id and a.status <> 'revoked'))
    from v4.certificates c
    join v4.products p on p.bot_id = c.bot_id and p.id = c.product_id
   where c.bot_id = p_bot_id and c.code = p_code
$$;

-- Код выданного сертификата ученика за курс (для ссылки в панели и у помощника).
create or replace function v4.certificate_code_of(p_bot_id uuid, p_buyer_id uuid, p_product_id uuid)
returns text language sql stable security invoker set search_path = v4, pg_temp as $$
  select code from v4.certificates
   where bot_id = p_bot_id and buyer_id = p_buyer_id and product_id = p_product_id
$$;

revoke all on function v4.certificate_code() from public, anon, authenticated;
revoke all on function v4.certificate_by_code(uuid, text) from public, anon, authenticated;
revoke all on function v4.certificate_code_of(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function v4.certificate_code() to service_role, tenant_bot;
grant execute on function v4.certificate_by_code(uuid, text) to service_role, tenant_bot;
grant execute on function v4.certificate_code_of(uuid, uuid, uuid) to service_role, tenant_bot;

-- Страница заказа сайта магазина v4 (как /s/<магазин>/order/<n> у v3): номер,
-- состояние, состав, сумма и сколько осталось, реквизиты перевода для страны и
-- валюты заказа, есть ли онлайн-шлюзы (тогда «Оплатить» ведёт на pay_page, 116),
-- последний чек. Чужой заказ — null.
create or replace function v4.web_order_view(p_bot_id uuid, p_order_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object(
    'id', o.id, 'no', o.no, 'currency', o.currency, 'country', o.country,
    'total_minor', o.total_minor, 'due_minor', m.due_minor, 'created_at', o.created_at,
    'status', o.status, 'buyer_id', o.buyer_id,
    'state', case
      when o.status = 'fulfilled' then 'fulfilled'
      when o.status = 'cancelled' then 'cancelled'
      when o.status = 'expired' then 'expired'
      when exists (select 1 from v4.receipts r where r.order_id = o.id and r.status = 'waiting')
        then 'review'
      when m.money_state in ('paid', 'overpaid') then 'paid'
      when m.money_state = 'partial' then 'partial'
      else 'unpaid' end,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('title', g.title, 'qty', g.n)
                order by g.first_id), '[]'::jsonb)
                from (select i.title, count(*) as n, min(i.id) as first_id
                        from v4.order_items i
                       where i.bot_id = o.bot_id and i.order_id = o.id
                       group by i.product_id, i.title) g),
    'transfer', (select pm.details from v4.payment_methods pm
                  where pm.bot_id = o.bot_id and pm.kind = 'transfer' and pm.active
                    and pm.country = o.country and pm.currency = o.currency
                    and btrim(pm.details) <> ''
                  order by pm.created_at, pm.id limit 1),
    'online', exists (select 1 from v4.payment_methods pm
                       where pm.bot_id = o.bot_id and pm.active
                         and pm.kind in ('prodamus', 'apipay', 'robokassa', 'stripe', 'kaspi', 'nowpayments')
                         and (pm.country = o.country or pm.country is null)),
    'receipt', (select r.status from v4.receipts r where r.order_id = o.id
                 order by r.submitted_at desc, r.id desc limit 1))
  from v4.orders o
  join v4.order_money m on m.order_id = o.id
  where o.bot_id = p_bot_id and o.id = p_order_id and not o.is_test
$$;

revoke all on function v4.web_order_view(uuid, uuid) from public, anon, authenticated;
grant execute on function v4.web_order_view(uuid, uuid) to service_role, tenant_bot;

revoke all on function v4.buyer_page(uuid, uuid) from public, anon, authenticated;
grant execute on function v4.buyer_page(uuid, uuid) to service_role, tenant_bot;
revoke all on function v4.store_extras(uuid) from public, anon, authenticated;
grant execute on function v4.store_extras(uuid) to service_role, tenant_bot;
revoke all on function v4.store_reviews(uuid, uuid, integer, integer, integer) from public, anon, authenticated;
grant execute on function v4.store_reviews(uuid, uuid, integer, integer, integer) to service_role, tenant_bot;

select v4.bump_schema(154);

-- Проверка (должно вернуть 154 и объект с categories и products):
-- select v4.schema_version();
-- select jsonb_object_keys(v4.store_extras('<bot_id>'));
